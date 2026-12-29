/**
 * Mobile error reporting — thin Sentry adapter (no SDK dependency).
 *
 * EXPO_PUBLIC_SENTRY_DSN is a public ingest identifier (safe to bundle,
 * unlike API keys which must NEVER ship in the app). When it is unset,
 * reporting is honestly disabled: capture*() return false and send nothing.
 * Events are PII-scrubbed before sending; no user email, tokens, message
 * content or device identifiers are attached.
 *
 * Upgrade path: @sentry/react-native behind this same interface when native
 * crash reporting / source maps are needed (requires a dev build, not Expo Go).
 */

const REDACTED = '[REDACTED]';
const SENSITIVE_KEY =
  /(password|secret|token|authorization|cookie|api[-_]?key|refresh|otp|email|phone)/i;

export function scrubString(input: string): string {
  return input
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, `Bearer ${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED)
    .replace(/\b(?:sk|pk|rk|api)[-_][A-Za-z0-9_-]{12,}\b/gi, REDACTED)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, REDACTED)
    .replace(/\+?\d[\d\s-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 9 ? REDACTED : m))
    .slice(0, 2000);
}

export function scrubContext(
  context: Record<string, unknown> | undefined,
  depth = 0,
): Record<string, unknown> {
  if (!context || depth > 4) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (SENSITIVE_KEY.test(key)) out[key] = REDACTED;
    else if (typeof value === 'string') out[key] = scrubString(value);
    else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = scrubContext(value as Record<string, unknown>, depth + 1);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      out[key] = value;
    }
  }
  return out;
}

export interface ParsedDsn { ingestUrl: string; publicKey: string }

export function parseSentryDsn(dsn: string): ParsedDsn | null {
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/\//g, '');
    if (!url.username || !/^\d+$/.test(projectId)) return null;
    return {
      publicKey: url.username,
      ingestUrl: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
    };
  } catch {
    return null;
  }
}

export interface ObservabilityStatus {
  enabled: boolean;
  reason?: 'dsn_unset' | 'invalid_dsn';
  environment: string;
}

const rawDsn = (process.env.EXPO_PUBLIC_SENTRY_DSN ?? '').trim();
const parsedDsn = rawDsn ? parseSentryDsn(rawDsn) : null;
const environment = (process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT ?? '').trim()
  || (__DEV__ ? 'development' : 'production');

export function observabilityStatus(): ObservabilityStatus {
  if (parsedDsn) return { enabled: true, environment };
  return { enabled: false, reason: rawDsn ? 'invalid_dsn' : 'dsn_unset', environment };
}

function randomEventId(): string {
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
}

async function send(event: Record<string, unknown>): Promise<boolean> {
  if (!parsedDsn) return false;
  const eventId = randomEventId();
  const envelope = [
    JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify({
      event_id: eventId,
      timestamp: new Date().toISOString(),
      platform: 'javascript',
      environment,
      tags: { service: 'lingora-mobile' },
      ...event,
    }),
  ].join('\n');
  try {
    const res = await fetch(parsedDsn.ingestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsedDsn.publicKey}, sentry_client=lingora-thin-adapter/1.0`,
      },
      body: envelope,
    });
    return res.ok;
  } catch {
    return false; // reporting must never crash the app
  }
}

export async function captureException(
  error: unknown,
  context?: Record<string, unknown>,
): Promise<boolean> {
  const err = error instanceof Error ? error : new Error(String(error));
  return send({
    level: 'error',
    exception: { values: [{ type: err.name, value: scrubString(err.message) }] },
    extra: scrubContext(context),
  });
}

export async function captureMessage(
  message: string,
  context?: Record<string, unknown>,
): Promise<boolean> {
  return send({
    level: 'info',
    message: { formatted: scrubString(message) },
    extra: scrubContext(context),
  });
}

/**
 * Install a global JS error handler that reports (scrubbed) and then chains
 * to the previous handler so the red-box / crash behaviour is unchanged.
 * No-op returning the disabled status when no DSN is configured.
 */
export function initObservability(): ObservabilityStatus {
  const status = observabilityStatus();
  if (!status.enabled) return status;
  const errorUtils = (globalThis as {
    ErrorUtils?: {
      getGlobalHandler?: () => (error: unknown, isFatal?: boolean) => void;
      setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
    };
  }).ErrorUtils;
  if (errorUtils?.setGlobalHandler) {
    const previous = errorUtils.getGlobalHandler?.();
    errorUtils.setGlobalHandler((error, isFatal) => {
      void captureException(error, { isFatal: Boolean(isFatal) });
      previous?.(error, isFatal);
    });
  }
  return status;
}
