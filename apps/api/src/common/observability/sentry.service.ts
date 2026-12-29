import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { getCorrelationId } from './correlation';
import { scrubContext, scrubString } from './pii-scrub';

/**
 * Thin Sentry adapter (no SDK dependency).
 *
 * Why not @sentry/node? It is a heavy native-ish dependency tree; installing
 * it in this environment risks breaking the build, and everything we need
 * today is: capture scrubbed exceptions/messages with correlation id +
 * environment + release, only when SENTRY_DSN is set. This adapter speaks
 * Sentry's public envelope ingest API directly over fetch.
 *
 * Honest behaviour:
 *  - SENTRY_DSN unset/empty  -> disabled; capture*() return false, send
 *    nothing, and status() says so. No fake "reported" success.
 *  - DSN malformed           -> disabled with reason 'invalid_dsn'.
 *  - DSN set                 -> events are PII-scrubbed (see pii-scrub.ts),
 *    `sendDefaultPii` equivalent is OFF (no user email/ip/headers/body),
 *    delivery failures are logged (scrubbed) and return false, never throw
 *    into the request path.
 *
 * Upgrade path: replace this class with @sentry/node behind the same
 * ErrorReporter interface when source maps / performance tracing are wanted.
 * The DSN is a public ingest identifier, but still treat it as config, not
 * code: env only, never committed.
 */
export interface ErrorReporter {
  readonly enabled: boolean;
  status(): { enabled: boolean; reason?: string; environment: string };
  captureException(error: unknown, context?: Record<string, unknown>): Promise<boolean>;
  captureMessage(message: string, context?: Record<string, unknown>): Promise<boolean>;
}

export interface ParsedDsn {
  ingestUrl: string;
  publicKey: string;
}

export function parseSentryDsn(dsn: string): ParsedDsn | null {
  try {
    const url = new URL(dsn);
    if (!url.username || !/^https?:$/.test(url.protocol)) return null;
    const projectId = url.pathname.replace(/\//g, '');
    if (!/^\d+$/.test(projectId)) return null;
    return {
      publicKey: url.username,
      ingestUrl: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
    };
  } catch {
    return null;
  }
}

@Injectable()
export class SentryService implements ErrorReporter {
  private readonly logger = new Logger(SentryService.name);
  private readonly dsn: ParsedDsn | null;
  private readonly environment: string;
  private readonly release: string | undefined;
  /** Injectable for tests; defaults to global fetch. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);

  constructor() {
    const raw = process.env.SENTRY_DSN?.trim() ?? '';
    this.dsn = raw ? parseSentryDsn(raw) : null;
    if (raw && !this.dsn) {
      this.logger.warn('SENTRY_DSN is set but malformed; error reporting DISABLED.');
    }
    this.environment = process.env.SENTRY_ENVIRONMENT?.trim() || process.env.NODE_ENV || 'development';
    this.release = process.env.SENTRY_RELEASE?.trim() || undefined;
  }

  get enabled(): boolean {
    return this.dsn !== null;
  }

  status(): { enabled: boolean; reason?: string; environment: string } {
    if (this.dsn) return { enabled: true, environment: this.environment };
    return {
      enabled: false,
      reason: process.env.SENTRY_DSN?.trim() ? 'invalid_dsn' : 'dsn_unset',
      environment: this.environment,
    };
  }

  async captureException(error: unknown, context?: Record<string, unknown>): Promise<boolean> {
    const err = error instanceof Error ? error : new Error(String(error));
    return this.send({
      level: 'error',
      exception: {
        values: [{
          type: err.name,
          value: scrubString(err.message),
          stacktrace: err.stack ? { frames: parseStackFrames(err.stack) } : undefined,
        }],
      },
      extra: scrubContext(context),
    });
  }

  async captureMessage(message: string, context?: Record<string, unknown>): Promise<boolean> {
    return this.send({
      level: 'info',
      message: { formatted: scrubString(message) },
      extra: scrubContext(context),
    });
  }

  private async send(event: Record<string, unknown>): Promise<boolean> {
    if (!this.dsn) return false;
    const eventId = randomUUID().replace(/-/g, '');
    const payload = {
      event_id: eventId,
      timestamp: new Date().toISOString(),
      platform: 'node',
      environment: this.environment,
      ...(this.release ? { release: this.release } : {}),
      tags: { correlation_id: getCorrelationId() ?? 'none', service: 'lingora-api' },
      ...event,
    };
    const envelope = [
      JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }),
      JSON.stringify({ type: 'event' }),
      JSON.stringify(payload),
    ].join('\n');
    try {
      const res = await this.fetchImpl(this.dsn.ingestUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-sentry-envelope',
          'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${this.dsn.publicKey}, sentry_client=lingora-thin-adapter/1.0`,
        },
        body: envelope,
        signal: AbortSignal.timeout(3000),
      });
      if (!res.ok) {
        this.logger.warn(`Sentry ingest returned HTTP ${res.status}; event dropped.`);
        return false;
      }
      return true;
    } catch (err) {
      this.logger.warn(`Sentry ingest failed (${scrubString(String(err))}); event dropped.`);
      return false;
    }
  }
}

function parseStackFrames(stack: string): { filename: string; function?: string }[] {
  return stack
    .split('\n')
    .slice(1, 30)
    .map((line) => {
      const match = line.match(/at\s+(?:(.+?)\s+\()?(.+?):\d+:\d+\)?$/);
      return match
        ? { filename: scrubString(match[2]), ...(match[1] ? { function: match[1] } : {}) }
        : { filename: scrubString(line.trim()) };
    })
    .reverse(); // Sentry expects oldest frame first.
}
