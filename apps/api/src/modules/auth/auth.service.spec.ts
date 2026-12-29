/**
 * AuthService unit tests with mocked Prisma/providers.
 * PrismaService is mocked so the suite runs without a generated Prisma
 * client or a database (install used --ignore-scripts).
 */
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

import { resetEnvCacheForTests } from '../../common/config/env';
import { AuthService } from './auth.service';
import { EnvOAuthVerifier } from './oauth.provider';
import { hashOtp, hashToken } from './token-utils';

const savedEnv = { ...process.env };

function mockPrisma() {
  return {
    user: { findUnique: jest.fn(), create: jest.fn(), update: jest.fn() },
    role: { upsert: jest.fn().mockResolvedValue({ id: 'role-learner' }) },
    device: { create: jest.fn(), updateMany: jest.fn() },
    session: {
      create: jest.fn().mockResolvedValue({ id: 'session-1' }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest.fn(), findMany: jest.fn(),
    },
    authToken: {
      create: jest.fn().mockResolvedValue({ id: 'token-1' }),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      findUnique: jest.fn(),
    },
    otpChallenge: {
      create: jest.fn().mockResolvedValue({ id: 'otp-1' }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
    oAuthAccount: { findUnique: jest.fn(), create: jest.fn() },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
}

function makeService(prisma = mockPrisma()) {
  const passwords = {
    hash: jest.fn(async () => 'argon2-hash'),
    verify: jest.fn(async () => true),
  };
  const mail = { name: 'test', send: jest.fn(async () => ({ delivered: false, provider: 'test' })) };
  const sms = { name: 'test', sendOtp: jest.fn(async () => ({ delivered: false, provider: 'test' })) };
  const oauth = { isConfigured: jest.fn(() => false), verify: jest.fn() };
  const service = new AuthService(
    prisma as never, passwords as never, mail as never, sms as never, oauth as never,
  );
  return { service, prisma, passwords, mail, sms, oauth };
}

beforeEach(() => {
  process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/db';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-chars-long';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-chars!!';
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.APPLE_CLIENT_ID;
  resetEnvCacheForTests();
});
afterAll(() => { process.env = savedEnv; resetEnvCacheForTests(); });

describe('register', () => {
  it('creates a verification token (hashed) and mails it', async () => {
    const { service, prisma, mail } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'user-1', email: 'a@example.com' });
    const result = await service.register({
      email: 'A@Example.com', password: 'password123', displayName: 'A',
    });
    expect(result.userId).toBe('user-1');
    expect(result.emailVerified).toBe(false);
    expect(prisma.authToken.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ purpose: 'email_verification', userId: 'user-1' }),
    }));
    const stored = prisma.authToken.create.mock.calls[0][0].data.tokenHash as string;
    const mailed = (mail.send.mock.calls as unknown as [{ text: string }][])[0][0].text;
    const raw = mailed.split('\n').pop() as string;
    expect(stored).toBe(hashToken(raw));
    expect(stored).not.toBe(raw);
  });
});

describe('password reset', () => {
  it('request is generic for unknown emails (no enumeration, no mail)', async () => {
    const { service, prisma, mail } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(service.requestPasswordReset('nobody@example.com'))
      .resolves.toEqual({ accepted: true });
    expect(mail.send).not.toHaveBeenCalled();
    expect(prisma.authToken.create).not.toHaveBeenCalled();
  });

  it('confirm rejects used and expired tokens', async () => {
    const { service, prisma } = makeService();
    prisma.authToken.findUnique.mockResolvedValue({
      id: 't1', userId: 'u1', purpose: 'password_reset',
      expiresAt: new Date(Date.now() + 60_000), usedAt: new Date(),
    });
    await expect(service.confirmPasswordReset('x'.repeat(30), 'newpassword1'))
      .rejects.toMatchObject({ response: { code: 'TOKEN_USED' } });
    prisma.authToken.findUnique.mockResolvedValue({
      id: 't1', userId: 'u1', purpose: 'password_reset',
      expiresAt: new Date(Date.now() - 1000), usedAt: null,
    });
    await expect(service.confirmPasswordReset('x'.repeat(30), 'newpassword1'))
      .rejects.toMatchObject({ response: { code: 'TOKEN_EXPIRED' } });
  });

  it('confirm hashes the new password and revokes all sessions', async () => {
    const { service, prisma, passwords } = makeService();
    prisma.authToken.findUnique.mockResolvedValue({
      id: 't1', userId: 'u1', purpose: 'password_reset',
      expiresAt: new Date(Date.now() + 60_000), usedAt: null,
    });
    prisma.user.update.mockResolvedValue({});
    await expect(service.confirmPasswordReset('x'.repeat(30), 'newpassword1'))
      .resolves.toEqual({ reset: true });
    expect(passwords.hash).toHaveBeenCalledWith('newpassword1');
    expect(prisma.session.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'u1', revokedAt: null },
    }));
  });
});

describe('email verification confirm', () => {
  it('marks the user verified exactly once (token consumed)', async () => {
    const { service, prisma } = makeService();
    prisma.authToken.findUnique.mockResolvedValue({
      id: 't1', userId: 'u1', purpose: 'email_verification',
      expiresAt: new Date(Date.now() + 60_000), usedAt: null,
    });
    prisma.user.update.mockResolvedValue({});
    await expect(service.confirmEmailVerification('y'.repeat(30)))
      .resolves.toEqual({ verified: true });
    expect(prisma.authToken.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 't1' },
    }));
    expect(prisma.user.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { emailVerifiedAt: expect.any(Date) },
    }));
  });
});

describe('OTP', () => {
  const phone = '+989120000000';

  it('request stores a hashed code and sends via the SMS provider', async () => {
    const { service, prisma, sms } = makeService();
    prisma.user.findUnique.mockResolvedValue(null);
    const result = await service.requestOtp(phone);
    expect(result).toMatchObject({ accepted: true, expiresInSeconds: 300 });
    const data = prisma.otpChallenge.create.mock.calls[0][0].data;
    const sentCode = (sms.sendOtp.mock.calls as unknown as [string, string][])[0][1];
    expect(sentCode).toMatch(/^\d{6}$/);
    expect(data.codeHash).toBe(hashOtp(phone, sentCode));
    expect(data.codeHash).not.toBe(sentCode);
  });

  it('request is rate-limited by cooldown and hourly cap', async () => {
    const { service, prisma } = makeService();
    prisma.otpChallenge.findMany.mockResolvedValue([{ createdAt: new Date() }]);
    await expect(service.requestOtp(phone))
      .rejects.toMatchObject({ response: { code: 'OTP_RATE_LIMITED' } });
    prisma.otpChallenge.findMany.mockResolvedValue(
      Array.from({ length: 5 }, () => ({ createdAt: new Date(Date.now() - 10 * 60_000) })),
    );
    await expect(service.requestOtp(phone))
      .rejects.toMatchObject({ response: { code: 'OTP_RATE_LIMITED' } });
  });

  it('wrong code increments attempts; locked challenge rejects', async () => {
    const { service, prisma } = makeService();
    prisma.otpChallenge.findFirst.mockResolvedValue({
      id: 'otp-1', phone, codeHash: hashOtp(phone, '123456'),
      attempts: 0, maxAttempts: 5, consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(service.verifyOtp({ phone, code: '000000' }))
      .rejects.toMatchObject({ response: { code: 'OTP_INVALID' } });
    expect(prisma.otpChallenge.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { attempts: { increment: 1 } },
    }));
    prisma.otpChallenge.findFirst.mockResolvedValue({
      id: 'otp-1', phone, codeHash: hashOtp(phone, '123456'),
      attempts: 5, maxAttempts: 5, consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    await expect(service.verifyOtp({ phone, code: '123456' }))
      .rejects.toMatchObject({ response: { code: 'OTP_LOCKED' } });
  });

  it('correct code signs in an existing phone user', async () => {
    const { service, prisma } = makeService();
    prisma.otpChallenge.findFirst.mockResolvedValue({
      id: 'otp-1', phone, codeHash: hashOtp(phone, '123456'),
      attempts: 1, maxAttempts: 5, consumedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    });
    prisma.user.findUnique.mockResolvedValue({
      id: 'user-9', email: null, phone, phoneVerifiedAt: new Date(),
      deletedAt: null, status: 'active', roles: [{ role: { name: 'learner' } }],
    });
    const result = await service.verifyOtp({ phone, code: '123456' });
    expect(result.userId).toBe('user-9');
    expect(result.accessToken).toBeTruthy();
    expect(prisma.otpChallenge.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { consumedAt: expect.any(Date) },
    }));
  });
});

describe('OAuth', () => {
  it('unconfigured provider: status false and login 503 (never faked)', async () => {
    const verifier = new EnvOAuthVerifier();
    expect(verifier.isConfigured('google')).toBe(false);
    await expect(verifier.verify('google', 'token')).rejects.toMatchObject({
      response: { code: 'OAUTH_NOT_CONFIGURED' },
    });
    const { service } = makeService();
    expect(service.oauthStatus('apple')).toEqual({ provider: 'apple', configured: false });
    await expect(service.oauthLogin('myspace', { idToken: 'x'.repeat(30) }))
      .rejects.toThrow('Unknown OAuth provider');
  });

  it('verified claims create a passwordless user linked to the provider', async () => {
    const { service, prisma, oauth } = makeService();
    oauth.verify.mockResolvedValue({
      providerUserId: 'google-sub-1', email: 'g@example.com',
      emailVerified: true, displayName: 'G User',
    });
    prisma.oAuthAccount.findUnique.mockResolvedValue(null);
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({ id: 'user-g', email: 'g@example.com' });
    const result = await service.oauthLogin('google', { idToken: 'x'.repeat(30) });
    expect(result.userId).toBe('user-g');
    expect(prisma.user.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ passwordHash: null, email: 'g@example.com' }),
    }));
  });

  it('refuses to link an unverified provider email to an existing account', async () => {
    const { service, prisma, oauth } = makeService();
    oauth.verify.mockResolvedValue({
      providerUserId: 'google-sub-2', email: 'victim@example.com',
      emailVerified: false, displayName: null,
    });
    prisma.oAuthAccount.findUnique.mockResolvedValue(null);
    prisma.user.findUnique.mockResolvedValue({
      id: 'victim', email: 'victim@example.com', roles: [],
    });
    await expect(service.oauthLogin('google', { idToken: 'x'.repeat(30) }))
      .rejects.toMatchObject({ response: { code: 'OAUTH_EMAIL_UNVERIFIED' } });
  });
});
