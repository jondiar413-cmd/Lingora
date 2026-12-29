"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthGate";
import { Alert, Field, buttonStyle, colors, inputStyle } from "@/components/ui";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(email, password);
      const next = searchParams.get("next");
      // Only follow same-site paths from ?next= (no open redirects).
      router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section style={{ maxWidth: 440, margin: "48px auto", display: "grid", gap: 16 }}>
      <div>
        <h1 style={{ fontSize: 32, margin: "8px 0" }}>Sign in to LINGORA CMS</h1>
        <p style={{ color: colors.muted, margin: 0 }}>
          Author, reviewer, admin and viewer accounts sign in with the same
          LINGORA API credentials. Your role decides what you can edit —
          viewers are read-only.
        </p>
      </div>
      <form
        onSubmit={onSubmit}
        style={{
          display: "grid", gap: 16, background: "#fff",
          border: `1px solid ${colors.border}`, borderRadius: 14, padding: 24,
        }}
      >
        <Field label="Email">
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            style={inputStyle}
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your password"
            style={inputStyle}
          />
        </Field>
        {error ? <Alert kind="error">{error}</Alert> : null}
        <button type="submit" disabled={busy} style={buttonStyle("primary", busy)}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p style={{ color: colors.muted, fontSize: 13, margin: 0 }}>
        Session note (Phase 2): the access token is kept in sessionStorage
        for this tab only. An httpOnly-cookie BFF proxy is the recommended
        hardening before public deployment — see apps/cms/README.md.
      </p>
    </section>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<p style={{ color: colors.muted }}>Loading sign-in…</p>}>
      <LoginForm />
    </Suspense>
  );
}
