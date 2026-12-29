/**
 * PII / secret scrubbing for logs, Sentry events and metric labels.
 *
 * Applied before anything leaves the process (error reporting) and before
 * structured log lines are emitted. This is defence-in-depth, NOT a licence
 * to log user content: callers must still avoid logging message bodies,
 * transcripts, emails or tokens in the first place.
 *
 * Rules:
 *  - Object keys that look like credentials/PII are replaced wholesale.
 *  - Strings are pattern-scrubbed (emails, bearer/JWT/API-key shapes,
 *    phone numbers, long hex/base64 secrets, URLs with credentials).
 *  - Depth, array length and string length are capped so a pathological
 *    payload cannot blow up a log line or an error event.
 *  - Circular references become "[Circular]"; functions/symbols are dropped.
 */

export const REDACTED = '[REDACTED]';

const SENSITIVE_KEY =
  /(password|passwd|secret|token|authorization|cookie|api[-_]?key|refresh|otp|code[-_]?hash|push[-_]?token|private[-_]?key|receipt|session[-_]?id|provider[-_]?(sub|customer|txn)|storage[-_]?key|email|phone|ip[-_]?address|display[-_]?name|avatar)/i;

const MAX_DEPTH = 6;
const MAX_ARRAY = 50;
const MAX_STRING = 2000;

export function scrubString(input: string): string {
  let out = input;
  // Authorization schemes + JWTs (three base64url segments).
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`);
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED);
  // Common API-key shapes (sk-…, sk-proj-…, generic key prefixes).
  out = out.replace(/\b(?:sk|pk|rk|api)[-_][A-Za-z0-9_-]{12,}\b/gi, REDACTED);
  // URL credentials: scheme://user:pass@host
  out = out.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]+@/gi, `$1${REDACTED}@`);
  // Email addresses.
  out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED);
  // E.164-ish / long phone numbers (9+ digits, optional + and separators).
  out = out.replace(/\+?\d[\d\s-]{8,}\d/g, (m) =>
    m.replace(/\D/g, '').length >= 9 ? REDACTED : m,
  );
  // Long hex blobs (hashes, raw tokens) — 32+ hex chars.
  out = out.replace(/\b[0-9a-f]{32,}\b/gi, REDACTED);
  if (out.length > MAX_STRING) out = `${out.slice(0, MAX_STRING)}…[truncated]`;
  return out;
}

export function scrubValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubString(value.message),
      // Stack frames contain file paths only in our builds; still scrub.
      stack: value.stack ? scrubString(value.stack) : undefined,
    };
  }
  if (typeof value !== 'object') return undefined; // functions, symbols, bigint
  if (depth >= MAX_DEPTH) return '[MaxDepth]';
  if (seen.has(value)) return '[Circular]';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      const items = value.slice(0, MAX_ARRAY).map((v) => scrubValue(v, depth + 1, seen));
      if (value.length > MAX_ARRAY) items.push(`…[${value.length - MAX_ARRAY} more]`);
      return items;
    }
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? REDACTED : scrubValue(v, depth + 1, seen);
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

/** Scrub an arbitrary context bag into a plain record safe to serialise. */
export function scrubContext(
  context: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!context) return {};
  const scrubbed = scrubValue(context);
  return scrubbed && typeof scrubbed === 'object' && !Array.isArray(scrubbed)
    ? (scrubbed as Record<string, unknown>)
    : {};
}
