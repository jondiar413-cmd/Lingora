// Pure decision helpers for expiring, optionally single-use tokens
// (password reset, email verification, refresh-token rotation).
// Callers own persistence and hashing; these functions only decide whether
// a stored token record may be redeemed at a given moment.
export interface TokenRecord {
  /** When the token stops being valid. The token is invalid at this instant. */
  expiresAt: Date | string | number;
  /** Set when the token was redeemed; only consulted for single-use tokens. */
  usedAt?: Date | string | number | null;
  /** Set when the token was explicitly revoked. */
  revokedAt?: Date | string | number | null;
}

export type TokenRejection = 'invalid' | 'revoked' | 'already-used' | 'expired';
export type TokenDecision = { valid: true } | { valid: false; reason: TokenRejection };

export interface EvaluateTokenOptions {
  /** Reject tokens that were already redeemed. Defaults to true. */
  singleUse?: boolean;
  /** Tolerated clock skew in ms, applied to the expiry check. Defaults to 0. */
  clockSkewMs?: number;
}

function toTime(value: Date | string | number | null | undefined): number {
  if (value == null) return Number.NaN;
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/** True when `expiresAt` is at or before `now` (JWT `exp` semantics). */
export function isTokenExpired(
  expiresAt: Date | string | number,
  now: Date = new Date(),
  clockSkewMs = 0,
): boolean {
  const expiry = toTime(expiresAt);
  return Number.isNaN(expiry) || expiry <= now.getTime() - clockSkewMs;
}

/**
 * Decide whether a token record may be redeemed at `now`.
 * Rejection precedence: invalid (unparseable expiry) > revoked >
 * already-used > expired, so callers can surface the most specific cause
 * and detect replay of a redeemed token even after it would have expired.
 */
export function evaluateToken(
  record: TokenRecord,
  now: Date = new Date(),
  options: EvaluateTokenOptions = {},
): TokenDecision {
  const { singleUse = true, clockSkewMs = 0 } = options;
  if (Number.isNaN(toTime(record.expiresAt))) return { valid: false, reason: 'invalid' };
  if (record.revokedAt != null) return { valid: false, reason: 'revoked' };
  if (singleUse && record.usedAt != null) return { valid: false, reason: 'already-used' };
  if (isTokenExpired(record.expiresAt, now, clockSkewMs)) {
    return { valid: false, reason: 'expired' };
  }
  return { valid: true };
}

/** Convenience boolean form of {@link evaluateToken}. */
export function isTokenValid(
  record: TokenRecord,
  now: Date = new Date(),
  options: EvaluateTokenOptions = {},
): boolean {
  return evaluateToken(record, now, options).valid;
}
