import { useState, type FormEvent } from "react";
import { z } from "zod";
import { auth } from "../../lib/client";
import { Notice } from "../../ui/primitives";
import { Brand } from "../../ui/Brand";
// Opened from a link the owner sent. The secret part comes after the #, which browsers never send.
export function Join() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    try {
      const response = await fetch("/api/people/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ link: location.hash.slice(1), email, password }),
      });
      if (!response.ok) {
        const answer = z
          .object({ error: z.string() })
          .safeParse(await response.json().catch(() => null));
        setError(
          answer.success
            ? answer.data.error
            : "We cannot connect right now. Please try again.",
        );
        return;
      }
      await auth.auth.signInWithPassword({ email, password });
      location.replace("/");
    } catch {
      setError("We cannot connect right now. Please try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="startup">
      <div className="auth-card">
        <a className="brand auth-brand" href="/">
          <Brand showName />
        </a>
        <h1>Choose a password.</h1>
        <p>This link works once, for the email it was made for.</p>
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="join-email">Email address</label>
          <input
            id="join-email"
            name="email"
            type="email"
            autoComplete="username"
            required
          />
          <label htmlFor="join-password">New password</label>
          <input
            id="join-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={72}
            required
          />
          <small className="field-hint">Use at least 12 characters.</small>
          <button className="primary full" disabled={pending}>
            {pending ? "One moment…" : "Join"}
          </button>
        </form>
        {error && <Notice error>{error}</Notice>}
      </div>
    </main>
  );
}
