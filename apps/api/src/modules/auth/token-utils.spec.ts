import { validateIdTokenClaims } from './oauth.provider';
import {
  generateOtpCode, generateRawToken, hashOtp, hashToken, normalizePhone, otpMatches,
  otpVerdict, tokenVerdict,
} from './token-utils';

describe('auth tokens', () => {
  it('generates unique raw tokens and stores only a stable hash', () => {
    const a = generateRawToken();
    const b = generateRawToken();
    expect(a).not.toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(hashToken(a)).toEqual(hashToken(a));
    expect(hashToken(a)).not.toContain(a);
    expect(hashToken(a)).toHaveLength(64);
  });

  it('verdict: ok / used / expired (single-use + expiry)', () => {
    const now = new Date('2026-01-01T00:00:00Z');
    expect(tokenVerdict({ expiresAt: new Date(now.getTime() + 1000), usedAt: null }, now)).toBe('ok');
    expect(tokenVerdict({ expiresAt: new Date(now.getTime() + 1000), usedAt: now }, now)).toBe('used');
    expect(tokenVerdict({ expiresAt: new Date(now.getTime() - 1), usedAt: null }, now)).toBe('expired');
    // Used wins over expired: a consumed token never becomes usable again.
    expect(tokenVerdict({ expiresAt: new Date(now.getTime() - 1), usedAt: now }, now)).toBe('used');
  });
});

describe('OTP helpers', () => {
  it('generates zero-padded 6-digit codes', () => {
    expect(generateOtpCode(() => 42)).toBe('000042');
    expect(generateOtpCode(() => 999999)).toBe('999999');
    expect(generateOtpCode()).toMatch(/^\d{6}$/);
  });

  it('hash is phone-bound and matches only the right code', () => {
    const stored = hashOtp('+989120000000', '123456');
    expect(otpMatches('+989120000000', '123456', stored)).toBe(true);
    expect(otpMatches('+989120000000', '123457', stored)).toBe(false);
    expect(otpMatches('+989130000000', '123456', stored)).toBe(false);
  });

  it('verdict: locked at maxAttempts, expired, consumed', () => {
    const now = new Date();
    const base = {
      expiresAt: new Date(now.getTime() + 60_000), consumedAt: null,
      attempts: 0, maxAttempts: 5,
    };
    expect(otpVerdict(base, now)).toBe('ok');
    expect(otpVerdict({ ...base, attempts: 5 }, now)).toBe('locked');
    expect(otpVerdict({ ...base, expiresAt: new Date(now.getTime() - 1) }, now)).toBe('expired');
    expect(otpVerdict({ ...base, consumedAt: now }, now)).toBe('consumed');
  });

  it('normalizes phone formatting', () => {
    expect(normalizePhone('+98 912-000 0000')).toBe('+989120000000');
  });
});

describe('OAuth ID-token claim validation', () => {
  const nowSeconds = 1_700_000_000;
  const good = {
    sub: '123', iss: 'https://accounts.google.com', aud: 'client-1', exp: nowSeconds + 600,
  };
  const opts = { clientId: 'client-1', issuers: ['https://accounts.google.com'], nowSeconds };

  it('accepts valid claims', () => {
    expect(validateIdTokenClaims(good, opts)).toBeNull();
  });
  it('rejects wrong audience / issuer / expired / missing sub', () => {
    expect(validateIdTokenClaims({ ...good, aud: 'other' }, opts)).toBe('bad audience');
    expect(validateIdTokenClaims({ ...good, iss: 'evil' }, opts)).toBe('bad issuer');
    expect(validateIdTokenClaims({ ...good, exp: nowSeconds - 1 }, opts)).toBe('expired');
    expect(validateIdTokenClaims({ ...good, sub: '' }, opts)).toBe('missing sub');
  });
});
