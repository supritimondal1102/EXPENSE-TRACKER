import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";
import {
  clearDummySession,
  getDummySession,
  initializeDummyAccounts,
} from "./dummy";

export type AuthIntent = "login" | "register" | "reset";
export type Session = {
  id: string;
  name: string;
  email?: string;
};
export const sessionEvent = "PennyWise:session-ended";

export function readAuthConfig(env: Record<string, string | undefined>) {
  const authority = env.VITE_COGNITO_AUTHORITY?.trim().replace(/\/$/, "") ?? "";
  const domain = env.VITE_COGNITO_DOMAIN?.trim().replace(/\/$/, "") ?? "";
  const clientId = env.VITE_COGNITO_CLIENT_ID?.trim() ?? "";
  const api = env.VITE_API_BASE_URL?.trim() ?? "";
  const scope =
    env.VITE_COGNITO_SCOPES?.trim() ||
    "openid email profile expenses/read expenses/write";
  const mode =
    env.VITE_DATA_MODE?.trim() ||
    (authority || domain || clientId || api ? "api" : "dummy");
  if (mode === "dummy")
    return { dummy: true, error: "", settings: null } as const;
  try {
    if (mode !== "api") throw new Error();
    if (!authority || !domain || !clientId || !api) throw new Error();
    const issuer = new URL(authority),
      host = new URL(domain),
      backend = new URL(api);
    if (
      issuer.protocol !== "https:" ||
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash ||
      issuer.pathname === "/"
    )
      throw new Error();
    if (host.protocol !== "https:" || host.origin !== domain) throw new Error();
    if (
      backend.username ||
      backend.password ||
      backend.search ||
      backend.hash ||
      (backend.protocol !== "https:" &&
        !(
          backend.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(backend.hostname)
        ))
    )
      throw new Error();
    if (!scope.split(/\s+/).includes("openid")) throw new Error();
    return {
      dummy: false,
      error: "",
      settings: { authority, domain, clientId, scope },
    } as const;
  } catch {
    return {
      dummy: false,
      error:
        "Account sign-in is not configured correctly. Please contact the project administrator.",
      settings: null,
    } as const;
  }
}

export const authConfig = readAuthConfig(import.meta.env);
let manager: UserManager | undefined;
let generation = 0;
let sessionController = new AbortController();
let refreshing: Promise<User | null> | undefined;
let restoring: Promise<Session | null> | undefined;
const authChannel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("PennyWise-auth")
    : null;

export function sessionFromUser(user: User): Session {
  return {
    id: user.profile.sub,
    name: user.profile.name || user.profile.email || "Personal workspace",
    email: user.profile.email,
  };
}

export function getAuthManager(intent: AuthIntent = "login"): UserManager {
  if (manager && intent === "login") return manager;
  const settings = authConfig.settings;
  if (!settings)
    throw new Error(authConfig.error || "Account sign-in is not enabled yet.");
  const path =
    intent === "register"
      ? "/signup"
      : intent === "reset"
        ? "/forgotPassword"
        : "/oauth2/authorize";
  const instance = new UserManager({
    authority: settings.authority,
    client_id: settings.clientId,
    redirect_uri: `${window.location.origin}/auth/callback`,
    response_type: "code",
    scope: settings.scope,
    automaticSilentRenew: false,
    // Cognito refresh tokens support renewal; iframe prompt=none is not required.
    loadUserInfo: false,
    monitorSession: false,
    requestTimeoutInSeconds: 15,
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
    metadata: {
      issuer: settings.authority,
      authorization_endpoint: `${settings.domain}${path}`,
      token_endpoint: `${settings.domain}/oauth2/token`,
      revocation_endpoint: `${settings.domain}/oauth2/revoke`,
      jwks_uri: `${settings.authority}/.well-known/jwks.json`,
    },
  });
  if (intent === "login") manager = instance;
  return instance;
}

export function getSessionSignal() {
  return sessionController.signal;
}

export async function endSession(
  message = "",
  broadcast = false,
): Promise<void> {
  generation++;
  sessionController.abort();
  sessionController = new AbortController();
  restoring = undefined;
  // Clear visible data immediately, including when token-storage cleanup fails.
  window.dispatchEvent(new CustomEvent(sessionEvent, { detail: message }));
  if (broadcast) authChannel?.postMessage("logout");
  if (authConfig.dummy) clearDummySession();
  if (authConfig.settings) await getAuthManager().removeUser();
}

authChannel?.addEventListener("message", (event) => {
  if (event.data === "logout")
    void endSession("You signed out in another tab.").catch(() => {});
});

export async function renewUser(): Promise<User | null> {
  if (refreshing) return refreshing;
  const epoch = generation;
  refreshing = (async () => {
    try {
      const auth = getAuthManager();
      const previous = await auth.getUser();
      if (!previous?.refresh_token) throw new Error("No refresh session");
      const user = await auth.signinSilent();
      if (epoch !== generation) {
        await auth.removeUser();
        throw new Error("Session ended");
      }
      if (!user || user.expired || user.profile.sub !== previous.profile.sub)
        throw new Error("Invalid refreshed session");
      return user;
    } catch {
      if (epoch === generation)
        await endSession("Your session expired. Please sign in again.");
      throw new Error("Your session expired. Please sign in again.");
    } finally {
      refreshing = undefined;
    }
  })();
  return refreshing;
}

export async function getAccessToken(): Promise<string> {
  const epoch = generation;
  let user = await getAuthManager().getUser();
  if (!user || user.expired || (user.expires_in ?? 0) < 30)
    user = await renewUser();
  if (epoch !== generation || !user?.access_token || !user.profile.sub)
    throw new Error("Please sign in again.");
  return user.access_token;
}

export function restoreSession(): Promise<Session | null> {
  // Share callback processing across React StrictMode mounts; codes are single-use.
  if (restoring) return restoring;
  const epoch = generation;
  restoring = (async () => {
    if (authConfig.error) {
      if (window.location.pathname === "/auth/callback")
        window.history.replaceState({}, "", "/login");
      throw new Error(authConfig.error);
    }
    if (authConfig.dummy) {
      if (window.location.pathname === "/auth/callback") {
        window.history.replaceState({}, "", "/login");
        throw new Error("Use the local sign-in form in dummy-data mode.");
      }
      await initializeDummyAccounts();
      return epoch === generation ? getDummySession() : null;
    }
    const auth = getAuthManager();
    let user: User | null;
    if (window.location.pathname === "/auth/callback") {
      try {
        user = await auth.signinRedirectCallback();
      } finally {
        window.history.replaceState({}, "", "/login");
      }
    } else {
      user = await auth.getUser();
      if (user && (user.expired || (user.expires_in ?? 0) < 30))
        user = await renewUser();
    }
    if (epoch !== generation) return null;
    if (!user) return null;
    if (!user.profile.sub || !user.access_token || user.expired) {
      await auth.removeUser();
      throw new Error(
        "Your session could not be verified. Please sign in again.",
      );
    }
    window.history.replaceState({}, "", "/");
    return sessionFromUser(user);
  })();
  return restoring;
}

export async function beginSignIn(intent: AuthIntent): Promise<void> {
  const auth = getAuthManager(intent);
  await auth.clearStaleState();
  await auth.signinRedirect();
}

export async function signOut(): Promise<void> {
  await endSession("", true);
  if (authConfig.settings) {
    const url = new URL(`${authConfig.settings.domain}/logout`);
    url.searchParams.set("client_id", authConfig.settings.clientId);
    url.searchParams.set("logout_uri", `${window.location.origin}/login`);
    window.location.assign(url.href);
  } else window.history.replaceState({}, "", "/login");
}
