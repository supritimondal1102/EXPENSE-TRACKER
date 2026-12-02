import { useState, type FormEvent } from "react";
import type { AuthIntent, Session } from "./auth";
import {
  loginDummy,
  registerDummy,
  requestDummyReset,
  resetDummyPassword,
  sampleAccount,
} from "./dummy";

export default function DummyAuthForm({
  intent,
  onSession,
  onNavigate,
}: {
  intent: AuthIntent;
  onSession: (session: Session) => void;
  onNavigate: (intent: AuthIntent) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [code, setCode] = useState("");
  const [sentCode, setSentCode] = useState("");
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const registering = intent === "register",
    resetting = intent === "reset";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (resetting) {
        if (sentCode) {
          await resetDummyPassword(email, code, password, confirmation);
          setPassword("");
          setConfirmation("");
          setCode("");
          setComplete(true);
        } else setSentCode(await requestDummyReset(email));
      } else {
        const session = registering
          ? await registerDummy(name, email, password, confirmation)
          : await loginDummy(email, password);
        setPassword("");
        setConfirmation("");
        onSession(session);
      }
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "The operation could not be completed. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (complete)
    return (
      <div className="password-reset-success" role="status">
        <strong>Password updated</strong>
        <p>Sign in with your new password to return to your workspace.</p>
      </div>
    );

  return (
    <>
      <form
        className="local-auth-form"
        onSubmit={submit}
        aria-label={
          registering
            ? "Create account form"
            : resetting
              ? "Password reset form"
              : "Sign in form"
        }
      >
        <fieldset disabled={busy}>
          {registering && (
            <>
              <label htmlFor="account-name">Full name</label>
              <input
                id="account-name"
                autoComplete="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Your name"
                maxLength={80}
                required
              />
            </>
          )}
          <label htmlFor="account-email">Email address</label>
          <input
            id="account-email"
            type="email"
            autoComplete="username"
            value={email}
            readOnly={!!sentCode}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            maxLength={254}
            required
          />
          {sentCode && (
            <>
              <div className="local-reset-code" role="status">
                <strong>
                  Your test reset code:{" "}
                  <span data-testid="reset-code">{sentCode}</span>
                </strong>
                <p>
                  This code is shown here for the local simulation. No email is
                  sent. It expires in 10 minutes.
                </p>
              </div>
              <label htmlFor="reset-code">Reset code</label>
              <input
                id="reset-code"
                autoComplete="one-time-code"
                inputMode="numeric"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                pattern="[0-9]{6}"
                maxLength={6}
                required
              />
            </>
          )}
          {(!resetting || sentCode) && (
            <>
              <label htmlFor="account-password">
                {resetting ? "New password" : "Password"}
              </label>
              <div className="password-input">
                <input
                  id="account-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={
                    registering || resetting
                      ? "new-password"
                      : "current-password"
                  }
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={registering || resetting ? 8 : undefined}
                  maxLength={128}
                  required
                  aria-describedby={
                    registering || resetting ? "password-hint" : undefined
                  }
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
              {(registering || resetting) && (
                <>
                  <p id="password-hint" className="password-hint">
                    Use 8–128 characters with uppercase, lowercase, and a
                    number.
                  </p>
                  <label htmlFor="confirm-password">Confirm password</label>
                  <input
                    id="confirm-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    maxLength={128}
                    required
                  />
                </>
              )}
            </>
          )}
          {error && (
            <div className="error-box" role="alert">
              {error}
            </div>
          )}
          <button className="button primary auth-submit" type="submit">
            {busy
              ? "Please wait…"
              : registering
                ? "Create account"
                : resetting
                  ? sentCode
                    ? "Reset password"
                    : "Get reset code"
                  : "Sign in"}
          </button>
          {sentCode && (
            <button
              type="button"
              className="text-button auth-forgot"
              onClick={() => {
                setSentCode("");
                setCode("");
                setError("");
              }}
            >
              Request a new code
            </button>
          )}
        </fieldset>
      </form>
      {intent === "login" && (
        <>
          <button
            className="text-button auth-forgot"
            disabled={busy}
            onClick={() => onNavigate("reset")}
          >
            Forgot your password?
          </button>
          <div className="sample-account">
            <div>
              <strong>Try a sample account</strong>
              <p>
                {sampleAccount.email}
                <br />
                Password: <code>{sampleAccount.password}</code>
              </p>
            </div>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => {
                setEmail(sampleAccount.email);
                setPassword(sampleAccount.password);
                setError("");
              }}
            >
              Fill details
            </button>
          </div>
        </>
      )}
      <p className="auth-small">
        Dummy-data mode · Local test accounts only. Use a made-up password.
      </p>
    </>
  );
}
