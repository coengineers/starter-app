import { useContext, useState, type FormEvent } from "react";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { auth } from "../../lib/client";
import { config } from "../../lib/config";
import { DoorContext } from "../../lib/session";
import { Notice } from "../../ui/primitives";
import { Brand } from "../../ui/Brand";
import { brand } from "../../brand";
export function SignIn() {
  const { ended, checkAsleep } = useContext(DoorContext);
  const [mode, setMode] = useState<"signin" | "signup" | "recover">("signin");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password") ?? "");
    try {
      const result =
        mode === "recover"
          ? await auth.auth.resetPasswordForEmail(email, {
              redirectTo: location.origin + "/account",
            })
          : mode === "signup"
            ? await auth.auth.signUp({
                email,
                password,
                options: { emailRedirectTo: location.origin },
              })
            : await auth.auth.signInWithPassword({ email, password });
      if (result.error) {
        const { status } = result.error;
        // A database that does not answer is not a wrong password.
        const unanswered = !status || status >= 500;
        if (unanswered && (await checkAsleep())) return;
        setError(
          unanswered
            ? "We cannot connect right now. Please try again."
            : status === 429
              ? "Too many tries. Wait a minute, then try again."
              : mode !== "signin"
                ? "We could not complete that request. Please try again."
                : config.stage === "practice"
                  ? "That didn't match. Use the practice password you chose in Cloudflare."
                  : config.signUp
                    ? "We could not sign you in. Check your email and password."
                    : "That didn't match. Check the email and password you were given.",
        );
      } else if (mode === "recover")
        setMessage(
          "If that account exists, check your email for a recovery link.",
        );
      else if (
        mode === "signup" &&
        !("session" in result.data && result.data.session)
      )
        setMessage("Check your email to finish creating your account.");
    } catch {
      setError("We cannot connect right now. Please try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="auth-page" role="main">
      <section className="auth-story">
        <a className="brand" href="/">
          <Brand />
        </a>
        <div className="auth-story-content">
          <span className="eyebrow">{brand.signInEyebrow}</span>
          <h2>{brand.signInHeading}</h2>
          <p>{brand.signInDescription}</p>
          {brand.illustrationUrl && (
            <div className="auth-art">
              <img src={brand.illustrationUrl} alt="" />
            </div>
          )}
        </div>
        <span className="auth-credit">{brand.footer}</span>
      </section>
      <section className="auth-form-side">
        <div className="auth-card">
          <a className="brand auth-brand" href="/">
            <Brand showName />
          </a>
          <p className="eyebrow">{brand.workspaceLabel}</p>
          <h1>
            {mode === "signup"
              ? brand.signUpHeading
              : mode === "recover"
                ? "Let’s get you back in."
                : brand.signInFormHeading}
          </h1>
          <p>
            {mode === "signup"
              ? brand.signUpDescription
              : mode === "recover"
                ? "We’ll send you a link to reset your password."
                : config.stage === "practice"
                  ? "Use member-a@example.test and your practice password."
                  : brand.signInFormDescription}
          </p>
          {ended && !error && (
            <Notice>Your session has ended. Please sign in again.</Notice>
          )}
          <form onSubmit={(event) => void submit(event)}>
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="Your email address"
              required
            />
            {mode !== "recover" && (
              <>
                <div className="label-row">
                  <label htmlFor="password">Password</label>
                  {mode === "signin" && config.signUp && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setMode("recover");
                        setError("");
                      }}
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={
                    mode === "signup" ? "new-password" : "current-password"
                  }
                  minLength={mode === "signup" ? 12 : undefined}
                  required
                />
                {config.stage === "live" && !config.signUp && (
                  <small className="field-hint">
                    Forgotten it? Ask the person who runs this app for a new
                    link.
                  </small>
                )}
                {mode === "signup" && (
                  <small className="field-hint">
                    Use at least 12 characters and a password unique to this
                    app.
                  </small>
                )}
              </>
            )}
            <button className="primary full" disabled={pending}>
              {pending
                ? "One moment…"
                : mode === "signup"
                  ? "Create account"
                  : mode === "recover"
                    ? "Send recovery link"
                    : "Sign in"}
              <ArrowRight size={17} />
            </button>
          </form>
          {error && <Notice error>{error}</Notice>}
          {message && <Notice>{message}</Notice>}
          {config.signUp && (
            <p className="auth-switch">
              {mode === "signin"
                ? "First time here? "
                : "Already have an account? "}
              <button
                className="text-button"
                onClick={() => {
                  setMode(mode === "signin" ? "signup" : "signin");
                  setError("");
                  setMessage("");
                }}
              >
                {mode === "signin" ? "Create an account" : "Sign in"}
              </button>
            </p>
          )}
          <div className="privacy-note">
            <ShieldCheck size={19} />
            <span>{brand.signInPrivacyNote}</span>
          </div>
        </div>
      </section>
    </div>
  );
}
