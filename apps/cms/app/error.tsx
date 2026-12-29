"use client";

import { useEffect } from "react";
import { captureException } from "@/lib/observability";

/**
 * Route error boundary: reports the error (scrubbed; no-op when
 * NEXT_PUBLIC_SENTRY_DSN is unset) and offers a retry. Never renders the
 * raw error message/stack to CMS users.
 */
export default function ErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    void captureException(error, { digest: error.digest ?? null, route: "cms" });
  }, [error]);

  return (
    <div role="alert" style={{ padding: 24 }}>
      <h1 style={{ fontSize: 20 }}>Something went wrong</h1>
      <p>The CMS hit an unexpected error. It has been logged for the team.</p>
      <button type="button" onClick={reset} style={{ minHeight: 44, padding: "8px 16px" }}>
        Try again
      </button>
    </div>
  );
}
