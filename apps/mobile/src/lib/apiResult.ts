import { ApiError } from './api';

/**
 * Honest result classification for Phase 4 endpoints, which may not be
 * live yet. 404/503 = endpoint/billing/AI not configured on the server;
 * 401 = sign-in needed; network/timeout = offline/unreachable. Callers
 * must label any local fallback as local — never present it as server data.
 */
export type UnavailableReason = 'notConfigured' | 'needsAuth' | 'offline' | 'error';

export type ApiResult<T> =
  | { status: 'ok'; data: T }
  | { status: 'unavailable'; reason: UnavailableReason; message: string; httpStatus?: number };

export function classifyError(err: unknown): { reason: UnavailableReason; message: string; httpStatus?: number } {
  if (err instanceof ApiError) {
    if (err.status === 404 || err.status === 503 || err.status === 501) {
      return { reason: 'notConfigured', message: err.message, httpStatus: err.status };
    }
    if (err.status === 401 || err.status === 403) {
      return { reason: 'needsAuth', message: err.message, httpStatus: err.status };
    }
    if (err.kind === 'network' || err.kind === 'timeout') {
      return { reason: 'offline', message: err.message };
    }
    return { reason: 'error', message: err.message, httpStatus: err.status };
  }
  return { reason: 'error', message: err instanceof Error ? err.message : 'Unknown error' };
}

export async function tryApi<T>(fn: () => Promise<T>): Promise<ApiResult<T>> {
  try {
    return { status: 'ok', data: await fn() };
  } catch (err) {
    const c = classifyError(err);
    return { status: 'unavailable', ...c };
  }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
export function str(...values: unknown[]): string | undefined {
  for (const v of values) if (typeof v === 'string' && v.length > 0) return v;
  return undefined;
}
export function num(...values: unknown[]): number | undefined {
  for (const v of values) if (typeof v === 'number' && Number.isFinite(v)) return v;
  return undefined;
}
export function bool(...values: unknown[]): boolean | undefined {
  for (const v of values) if (typeof v === 'boolean') return v;
  return undefined;
}
/** Unwrap `{data:{...}}` one level when present. */
export function unwrapData(payload: unknown): Record<string, unknown> | null {
  const root = asRecord(payload);
  if (!root) return null;
  return asRecord(root.data) ?? root;
}
