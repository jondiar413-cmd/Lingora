import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Correlation ids: every HTTP request gets an id (honouring a sane inbound
 * `x-correlation-id` / `x-request-id` from a trusted edge, otherwise a new
 * UUID). The id is echoed in the response header, included in error
 * envelopes, attached to structured logs via AsyncLocalStorage, and passed
 * to Sentry events — so one user-visible failure can be traced end to end
 * without logging any PII.
 */
export interface CorrelationContext {
  correlationId: string;
}

const storage = new AsyncLocalStorage<CorrelationContext>();

export function getCorrelationId(): string | undefined {
  return storage.getStore()?.correlationId;
}

export function runWithCorrelationId<T>(correlationId: string, fn: () => T): T {
  return storage.run({ correlationId }, fn);
}

const SAFE_ID = /^[A-Za-z0-9._-]{8,128}$/;

export function resolveCorrelationId(headerValue: unknown): string {
  const candidate = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  return typeof candidate === 'string' && SAFE_ID.test(candidate)
    ? candidate
    : randomUUID();
}

export type CorrelatedRequest = Request & { correlationId?: string };

/** Express middleware; registered for all routes in ObservabilityModule. */
export function correlationMiddleware(
  req: CorrelatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const correlationId = resolveCorrelationId(
    req.headers['x-correlation-id'] ?? req.headers['x-request-id'],
  );
  req.correlationId = correlationId;
  res.setHeader('x-correlation-id', correlationId);
  storage.run({ correlationId }, () => next());
}
