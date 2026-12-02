import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  removeUser: vi.fn(),
  signinSilent: vi.fn(),
  signinRedirect: vi.fn(),
  signinRedirectCallback: vi.fn(),
  clearStaleState: vi.fn(),
  settings: [] as Record<string, unknown>[],
}));
vi.mock("oidc-client-ts", () => ({
  UserManager: class {
    constructor(settings: Record<string, unknown>) {
      mocks.settings.push(settings);
    }
    getUser = mocks.getUser;
    removeUser = mocks.removeUser;
    signinSilent = mocks.signinSilent;
    signinRedirect = mocks.signinRedirect;
    signinRedirectCallback = mocks.signinRedirectCallback;
    clearStaleState = mocks.clearStaleState;
  },
  WebStorageStateStore: class {
    constructor(public settings: unknown) {}
  },
}));

const config = {
  VITE_API_BASE_URL: "https://api.example.test",
  VITE_COGNITO_AUTHORITY:
    "https://cognito-idp.ap-south-1.amazonaws.com/test_pool",
  VITE_COGNITO_DOMAIN: "https://PennyWise.auth.ap-south-1.amazoncognito.com",
  VITE_COGNITO_CLIENT_ID: "public-client",
};
const user = {
  profile: { sub: "alice", name: "Alice", email: "alice@example.test" },
  expired: false,
  expires_in: 3600,
  access_token: "access-only",
  refresh_token: "refresh",
};
let storage: Map<string, string>;
let fakeWindow: EventTarget & {
  location: {
    origin: string;
    pathname: string;
    assign: ReturnType<typeof vi.fn>;
  };
  history: { replaceState: ReturnType<typeof vi.fn> };
  sessionStorage: unknown;
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.settings.length = 0;
  mocks.getUser.mockReset().mockResolvedValue(user);
  mocks.signinSilent.mockReset().mockResolvedValue(user);
  mocks.signinRedirectCallback.mockReset().mockResolvedValue(user);
  mocks.removeUser.mockResolvedValue(undefined);
  mocks.signinRedirect.mockResolvedValue(undefined);
  mocks.clearStaleState.mockResolvedValue(undefined);
  for (const [name, value] of Object.entries(config)) vi.stubEnv(name, value);
  vi.stubEnv("VITE_DATA_MODE", "api");
  vi.stubEnv("VITE_COGNITO_SCOPES", "");
  storage = new Map();
  const store = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };
  fakeWindow = Object.assign(new EventTarget(), {
    location: {
      origin: "http://localhost:5173",
      pathname: "/",
      assign: vi.fn(),
    },
    history: { replaceState: vi.fn() },
    sessionStorage: store,
  });
  vi.stubGlobal("window", fakeWindow);
  vi.stubGlobal("sessionStorage", store);
  vi.stubGlobal("BroadcastChannel", undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("authentication configuration and entry points", () => {
  it("requires complete backend and account configuration", async () => {
    const { readAuthConfig } = await import("../src/auth");
    expect(readAuthConfig({ VITE_DATA_MODE: "api" }).error).toBeTruthy();
    expect(readAuthConfig({}).settings).toBeNull();
    expect(readAuthConfig({}).dummy).toBe(true);
    expect(readAuthConfig({ VITE_DATA_MODE: "unknown" }).error).toBeTruthy();
    expect(
      readAuthConfig({ VITE_API_BASE_URL: config.VITE_API_BASE_URL }).error,
    ).toBeTruthy();
    expect(readAuthConfig(config).settings?.clientId).toBe("public-client");
    expect(
      readAuthConfig({ ...config, VITE_COGNITO_DOMAIN: "http://unsafe.test" })
        .error,
    ).toBeTruthy();
    expect(
      readAuthConfig({ ...config, VITE_API_BASE_URL: "http://unsafe.test" })
        .error,
    ).toBeTruthy();
    expect(
      readAuthConfig({ ...config, VITE_COGNITO_SCOPES: "email" }).error,
    ).toBeTruthy();
  });
  it.each([
    ["login", "/oauth2/authorize"],
    ["register", "/signup"],
    ["reset", "/forgotPassword"],
  ] as const)("starts %s through Cognito", async (intent, path) => {
    const auth = await import("../src/auth");
    await auth.beginSignIn(intent);
    const settings = mocks.settings[0];
    expect(settings.response_type).toBe("code");
    expect(settings.disablePKCE).not.toBe(true);
    expect(settings.client_secret).toBeUndefined();
    expect(settings.redirect_uri).toBe("http://localhost:5173/auth/callback");
    expect(
      (settings.metadata as Record<string, string>).authorization_endpoint,
    ).toBe(config.VITE_COGNITO_DOMAIN + path);
    expect(mocks.signinRedirect).toHaveBeenCalledOnce();
  });
  it("cannot restore a session without account configuration", async () => {
    for (const name of Object.keys(config)) vi.stubEnv(name, "");
    const auth = await import("../src/auth");
    await expect(auth.restoreSession()).rejects.toThrow("not configured");
    expect(mocks.getUser).not.toHaveBeenCalled();
  });
});

describe("sessions and callbacks", () => {
  it("processes a callback only once and removes its parameters", async () => {
    fakeWindow.location.pathname = "/auth/callback";
    const auth = await import("../src/auth");
    const sessions = await Promise.all([
      auth.restoreSession(),
      auth.restoreSession(),
    ]);
    expect(sessions[0]?.id).toBe("alice");
    expect(mocks.signinRedirectCallback).toHaveBeenCalledOnce();
    expect(fakeWindow.history.replaceState).toHaveBeenCalledWith(
      {},
      "",
      "/login",
    );
  });
  it("does not create a session when callback validation fails", async () => {
    fakeWindow.location.pathname = "/auth/callback";
    mocks.signinRedirectCallback.mockRejectedValue(new Error("State mismatch"));
    const auth = await import("../src/auth");
    await expect(auth.restoreSession()).rejects.toThrow("State mismatch");
    expect(fakeWindow.history.replaceState).toHaveBeenCalledWith(
      {},
      "",
      "/login",
    );
  });
  it("uses the access token and renews expiring sessions once", async () => {
    const auth = await import("../src/auth");
    expect(await auth.getAccessToken()).toBe("access-only");
    mocks.getUser.mockResolvedValue({ ...user, expired: true });
    await Promise.all([auth.getAccessToken(), auth.getAccessToken()]);
    expect(mocks.signinSilent).toHaveBeenCalledOnce();
  });
  it("clears the session and aborts requests after failed renewal", async () => {
    mocks.getUser.mockResolvedValue({ ...user, expired: true });
    mocks.signinSilent.mockRejectedValue(new Error("Refresh denied"));
    const auth = await import("../src/auth");
    const signal = auth.getSessionSignal();
    const listener = vi.fn();
    fakeWindow.addEventListener(auth.sessionEvent, listener);
    await expect(auth.getAccessToken()).rejects.toThrow("session expired");
    expect(signal.aborted).toBe(true);
    expect(mocks.removeUser).toHaveBeenCalled();
    expect(listener).toHaveBeenCalledOnce();
  });
  it("cannot restore a session after logout during refresh", async () => {
    let complete: (value: typeof user) => void = () => {};
    mocks.signinSilent.mockImplementation(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const auth = await import("../src/auth");
    const pending = auth.renewUser();
    await vi.waitFor(() => expect(mocks.signinSilent).toHaveBeenCalled());
    await auth.endSession();
    complete(user);
    await expect(pending).rejects.toThrow("session expired");
    expect(mocks.removeUser).toHaveBeenCalled();
  });
  it("clears local session before directing the browser to Cognito logout", async () => {
    const auth = await import("../src/auth");
    const signal = auth.getSessionSignal();
    await auth.signOut();
    expect(signal.aborted).toBe(true);
    expect(mocks.removeUser).toHaveBeenCalledOnce();
    const url = new URL(fakeWindow.location.assign.mock.calls[0][0]);
    expect(url.pathname).toBe("/logout");
    expect(url.searchParams.get("logout_uri")).toBe(
      "http://localhost:5173/login",
    );
  });
});
