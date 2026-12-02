import { useEffect, useState } from "react";
import App from "./App";
import DummyAuthForm from "./DummyAuthForm";
import { getDummySession } from "./dummy";
import {
  authConfig,
  beginSignIn,
  getAuthManager,
  renewUser,
  restoreSession,
  sessionEvent,
  signOut,
  type AuthIntent,
  type Session,
} from "./auth";

export default function AuthRoot() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [intent, setIntent] = useState<AuthIntent>(
    window.location.pathname === "/register"
      ? "register"
      : window.location.pathname === "/forgot-password"
        ? "reset"
        : "login",
  );

  useEffect(() => {
    let alive = true;
    const ended = (event: Event) => {
      if (!alive) return;
      setSession(null);
      setLoading(false);
      setBusy(false);
      setIntent("login");
      setError((event as CustomEvent<string>).detail || "");
      window.history.replaceState({}, "", "/login");
    };
    window.addEventListener(sessionEvent, ended);
    void restoreSession()
      .then((value) => {
        if (alive) setSession(value);
      })
      .catch(() => {
        if (alive && !authConfig.error)
          setError(
            "Sign-in could not be completed. Please try again from this page.",
          );
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      window.removeEventListener(sessionEvent, ended);
    };
  }, []);

  useEffect(() => {
    if (!session) return;
    if (authConfig.dummy) {
      const check = () => {
        try {
          if (!getDummySession()) void logout();
        } catch {
          void logout();
        }
      };
      const timer = window.setInterval(check, 30_000);
      window.addEventListener("storage", check);
      return () => {
        window.clearInterval(timer);
        window.removeEventListener("storage", check);
      };
    }
    const events = getAuthManager().events;
    const refresh = () => {
      void renewUser().catch(() => {});
    };
    const removeExpiring = events.addAccessTokenExpiring(refresh);
    const removeExpired = events.addAccessTokenExpired(refresh);
    return () => {
      removeExpiring();
      removeExpired();
    };
  }, [session]);

  async function authenticate() {
    setError("");
    setBusy(true);
    try {
      await beginSignIn(intent);
    } catch {
      setError(
        "We couldn’t open sign-in. Check your connection and try again.",
      );
      setBusy(false);
    }
  }
  async function logout() {
    try {
      await signOut();
    } catch {
      setSession(null);
      setError(
        "You have been signed out of this page. Close this tab if your browser is blocking session cleanup.",
      );
    }
  }
  function changeIntent(value: AuthIntent) {
    setIntent(value);
    setError("");
    window.history.pushState(
      {},
      "",
      value === "register"
        ? "/register"
        : value === "reset"
          ? "/forgot-password"
          : "/login",
    );
  }
  useEffect(() => {
    const navigate = () =>
      setIntent(
        window.location.pathname === "/register"
          ? "register"
          : window.location.pathname === "/forgot-password"
            ? "reset"
            : "login",
      );
    window.addEventListener("popstate", navigate);
    return () => window.removeEventListener("popstate", navigate);
  }, []);

  if (loading)
    return (
      <div className="auth-loading" role="status">
        <span className="spinner" />
        <p>Checking your session…</p>
      </div>
    );
  if (session)
    return <App key={session.id} session={session} onSignOut={logout} />;

  const registering = intent === "register",
    resetting = intent === "reset";
  return (
    <div className="auth-shell">
      <section className="auth-story" aria-label="About PennyWise">
        <a href="/login" className="brand">
          <span className="brand-mark">
            p<span>·</span>
          </span>
          <span>
            PennyWise<span className="brand-period">.</span>
          </span>
        </a>
        <div className="auth-story-content">
          <p className="eyebrow">YOUR PERSONAL FINANCE WORKSPACE</p>
          <h2>
            A clearer picture
            <br />
            of your everyday.
          </h2>
          <p>
            Bring your expenses together. Understand where your money goes. Make
            your next decision with confidence.
          </p>
          <div className="auth-illustration" aria-hidden="true">
            <div className="illustration-heading">
              <span>Your spending, organized</span>
              <span>₹</span>
            </div>
            <div className="illustration-bars">
              {[36, 63, 47, 82, 58, 100, 74].map((height, index) => (
                <span key={index} style={{ height: `${height}%` }} />
              ))}
            </div>
            <div className="illustration-footer">
              <span>Track</span>
              <span>Understand</span>
              <span>Plan ahead</span>
            </div>
          </div>
          <ul className="auth-benefits">
            <li>
              <span>✓</span>Every expense in one place
            </li>
            <li>
              <span>✓</span>Simple, useful spending insights
            </li>
            <li>
              <span>✓</span>Designed for desktop and mobile
            </li>
          </ul>
        </div>
        <p className="auth-story-footer">
          Personal finance, with a little more clarity.
        </p>
      </section>
      <main className="auth-main" id="main">
        <div className="auth-card">
          <p className="eyebrow">
            {registering
              ? "START WITH PennyWise"
              : resetting
                ? "ACCOUNT RECOVERY"
                : "WELCOME TO PennyWise"}
          </p>
          <h1>
            {registering
              ? "Create your account"
              : resetting
                ? "Reset your password"
                : "Welcome back"}
          </h1>
          <p className="auth-subtitle">
            {registering
              ? "Your personal workspace for more mindful spending."
              : resetting
                ? "Get back to your workspace with a new password."
                : "Sign in to continue to your expense workspace."}
          </p>
          {!resetting && (
            <div className="auth-tabs" aria-label="Account access">
              <button
                className={!registering ? "selected" : ""}
                aria-pressed={!registering}
                disabled={busy}
                onClick={() => changeIntent("login")}
              >
                Sign in
              </button>
              <button
                className={registering ? "selected" : ""}
                aria-pressed={registering}
                disabled={busy}
                onClick={() => changeIntent("register")}
              >
                Create account
              </button>
            </div>
          )}
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          {authConfig.dummy ? (
            <DummyAuthForm
              key={intent}
              intent={intent}
              onSession={(value) => {
                window.history.replaceState({}, "", "/");
                setError("");
                setSession(value);
              }}
              onNavigate={changeIntent}
            />
          ) : authConfig.settings ? (
            <>
              <div className="auth-provider-note">
                <span className="auth-lock" aria-hidden="true">
                  <svg
                    width="21"
                    height="21"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                  >
                    <rect x="5" y="10" width="14" height="11" rx="2" />
                    <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
                  </svg>
                </span>
                <div>
                  <strong>
                    {registering
                      ? "A secure start"
                      : resetting
                        ? "Recover your account"
                        : "Secure account access"}
                  </strong>
                  <p>
                    {registering
                      ? "Create a password and verify your email on our secure registration page."
                      : resetting
                        ? "We’ll open the recovery page where you can request a code and choose a new password."
                        : "Continue to our secure sign-in page to enter your email and password."}
                  </p>
                </div>
              </div>
              <button
                className="button primary auth-submit"
                disabled={busy}
                onClick={() => void authenticate()}
              >
                {busy
                  ? "Opening secure sign-in…"
                  : registering
                    ? "Continue to registration"
                    : resetting
                      ? "Continue to password reset"
                      : "Continue to sign in"}
              </button>
              {intent === "login" && (
                <button
                  className="text-button auth-forgot"
                  disabled={busy}
                  onClick={() => changeIntent("reset")}
                >
                  Forgot your password?
                </button>
              )}
              <p className="auth-small">
                {registering
                  ? "Email verification and password requirements are handled on the next page."
                  : "You’ll return to PennyWise after completing this step."}
              </p>
            </>
          ) : (
            <div className="auth-setup-note" role="status">
              <strong>Account access is being set up</strong>
              <p>
                Sign-in and registration will be available once the account
                service is connected. Please contact the project administrator.
              </p>
            </div>
          )}
          {resetting && (
            <button
              className="text-button auth-forgot"
              disabled={busy}
              onClick={() => changeIntent("login")}
            >
              Back to sign in
            </button>
          )}
        </div>
        <footer className="auth-footer">
          PennyWise · Personal expense tracker
        </footer>
      </main>
    </div>
  );
}
