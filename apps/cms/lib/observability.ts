/**
 * CMS error reporting — thin Sentry adapter (no SDK dependency).
 *
 * NEXT_PUBLIC_SENTRY_DSN is a public ingest identifier (safe in the client
 * bundle; it is NOT a secret and grants no read access). When unset,
 * reporting is honestly disabled: capture*() return false and send nothing.
 * Events are PII-scrubbed; no session token, user email or request body is
 * ever attached. Server-side errors should also be captured by the API's
 * own Sentry adapter (apps/api/src/common/observability).
 *
 * Upgrade path: @sentry/nextjs behind this interface when source maps /
 * tracing are wanted.
 */

const REDACTED = "[REDACTED]";
const SENSITIVE_KEY =
  /(password|secret|token|authorization|cookie|api[-_]?key|refresh|otp|email|phone)/i;

export function scrubString(input: string): string {
  return input
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED)
    .replace(/\b(?:sk|pk|rk|api)[-_][A-Za-z0-9_-]{12,}\b/gi, REDACTED)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED)
    .slice(0, 2000);
}

export function scrubContext(
  context: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!context) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (SENSITIVE_KEY.test(key)) out[key] = REDACTED;
    else if (typeof value === "string") out[key] = scrubString(value);
    else if (typeof value === "number" || typeof value === "boolean" || value === null) out[key] = value;
  }
  return out;
}

export function parseSentryDsn(dsn: string): { ingestUrl: string; publicKey: string } | null {
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/\//g, "");
    if (!url.username || !/^\d+$/.test(projectId)) return null;
    return {
      publicKey: url.username,
      ingestUrl: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
    };
  } catch {
    return null;
  }
}

const rawDsn = (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();
const parsedDsn = rawDsn ? parseSentryDsn(rawDsn) : null;
const environment =
  (process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? "").trim() ||
  process.env.NODE_ENV ||
  "development";

export function observabilityStatus(): {
  enabled: boolean;
  reason?: "dsn_unset" | "invalid_dsn";
  environment: string;
} {
  if (parsedDsn) return { enabled: true, environment };
  return { enabled: false, reason: rawDsn ? "invalid_dsn" : "dsn_unset", environment };
}

async function send(event: Record<string, unknown>): Promise<boolean> {
  if (!parsedDsn) return false;
  const eventId = Array.from({ length: 32 }, () =>
    Math.floor(Math.random() * 16).toString(16),
  ).join("");
  const envelope = [
    JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: "event" }),
    JSON.stringify({
      event_id: eventId,
      timestamp: new Date().toISOString(),
      platform: "javascript",
      environment,
      tags: { service: "lingora-cms" },
      ...event,
    }),
  ].join("\n");
  try {
    const res = await fetch(parsedDsn.ingestUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsedDsn.publicKey}, sentry_client=lingora-thin-adapter/1.0`,
      },
      body: envelope,
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function captureException(
  error: unknown,
  context?: Record<string, unknown>,
): Promise<boolean> {
  const err = error instanceof Error ? error : new Error(String(error));
  return send({
    level: "error",
    exception: { values: [{ type: err.name, value: scrubString(err.message) }] },
    extra: scrubContext(context),
  });
}
