import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';

/** Pure token/OTP helpers (unit-tested without DB or Nest). */

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Raw single-use token sent to the user; only sha256(raw) is stored. */
export function generateRawToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function hashToken(raw: string): string {
  return sha256(raw);
}

export interface ExpiringTokenState {
  expiresAt: Date;
  usedAt: Date | null;
}

export type TokenVerdict = 'ok' | 'used' | 'expired';

export function tokenVerdict(token: ExpiringTokenState, now: Date = new Date()): TokenVerdict {
  if (token.usedAt) return 'used';
  if (token.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'ok';
}

export const EMAIL_VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
export const OTP_TTL_MS = 5 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_REQUESTS_PER_HOUR = 5;
export const OTP_COOLDOWN_MS = 60 * 1000;

/** 6-digit numeric code. `rand` is injectable for deterministic tests. */
export function generateOtpCode(rand: (max: number) => number = (m) => randomInt(m)): string {
  return String(rand(1_000_000)).padStart(6, '0');
}

/** Phone is mixed in so a leaked hash table can't be brute-forced per code alone. */
export function hashOtp(phone: string, code: string): string {
  return sha256(`${phone}:${code}`);
}

export function otpMatches(phone: string, code: string, storedHash: string): boolean {
  const a = Buffer.from(hashOtp(phone, code));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface OtpChallengeState {
  expiresAt: Date;
  consumedAt: Date | null;
  attempts: number;
  maxAttempts: number;
}

export type OtpVerdict = 'ok' | 'consumed' | 'expired' | 'locked';

export function otpVerdict(challenge: OtpChallengeState, now: Date = new Date()): OtpVerdict {
  if (challenge.consumedAt) return 'consumed';
  if (challenge.attempts >= challenge.maxAttempts) return 'locked';
  if (challenge.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'ok';
}

/** Normalise to E.164-ish: strip spaces/dashes/parens, keep leading +. */
export function normalizePhone(raw: string): string {
  return raw.replace(/[\s\-()]/g, '');
}

export const E164_REGEX = /^\+[1-9]\d{7,14}$/;
