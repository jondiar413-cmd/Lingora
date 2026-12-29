/**
 * PrivacyService tests with mocked Prisma/Queue (no live DB, no generated
 * Prisma client needed). Verifies: export shape + secret exclusion selects,
 * consent ledger derivation, deletion anonymisation + session revocation +
 * honest purge scheduling, and purge anonymisation.
 */
jest.mock('../../common/prisma/prisma.service', () => ({ PrismaService: class PrismaService {} }));
jest.mock('../../common/queue/queue.service', () => ({ QueueService: class QueueService {} }));

import { resetEnvCacheForTests } from '../../common/config/env';
import { ANONYMISED_BODY, DELETED_USER_LABEL, PrivacyService } from './privacy.service';

const savedEnv = { ...process.env };

function delegate(rows: unknown[] = []) {
  return {
    findMany: jest.fn(async () => rows),
    findFirst: jest.fn(async () => null),
    findUnique: jest.fn(async () => null),
    update: jest.fn(async () => ({})),
    updateMany: jest.fn(async () => ({ count: 2 })),
    deleteMany: jest.fn(async () => ({ count: 1 })),
    create: jest.fn(async () => ({})),
  };
}

const DELEGATES = [
  'user', 'profile', 'device', 'session', 'placementResult', 'lessonProgress',
  'attempt', 'savedWord', 'flashcard', 'srsReview', 'examAttempt',
  'skillProgress', 'dailyActivity', 'userAchievement', 'aiConversation',
  'aiUsage', 'speechAttempt', 'friend', 'groupMember', 'communityMessage',
  'directMessage', 'sharedContentPost', 'report', 'block', 'subscription',
  'entitlement', 'transaction', 'notification', 'mediaAsset', 'syncRecord',
  'oAuthAccount', 'weeklyGoal', 'periodChallenge', 'groupChallengeParticipant',
  'auditLog', 'authToken', 'otpChallenge',
] as const;

function mockPrisma() {
  const prisma: Record<string, unknown> = {
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  for (const name of DELEGATES) prisma[name] = delegate();
  return prisma as Record<string, ReturnType<typeof delegate>> & {
    $transaction: jest.Mock;
  };
}

beforeEach(() => {
  process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/lingora';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789-abcdef';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-0123456789-abcdef';
  process.env.ACCOUNT_DELETION_GRACE_DAYS = '30';
  resetEnvCacheForTests();
});
afterAll(() => { process.env = savedEnv; resetEnvCacheForTests(); });

describe('exportData', () => {
  it('returns user sections and never selects secrets', async () => {
    const prisma = mockPrisma();
    prisma.user.findFirst.mockResolvedValue({
      id: 'u1', email: 'a@example.com', status: 'active',
      profile: { displayName: 'A' },
      roles: [{ role: { name: 'learner' } }],
    } as never);
    prisma.savedWord.findMany.mockResolvedValue([{ id: 'w1' }] as never);
    const service = new PrivacyService(prisma as never, undefined);
    const data = await service.exportData('u1');

    expect(data.format).toBe('lingora-data-export');
    expect((data.user as Record<string, unknown>).roles).toEqual(['learner']);
    expect(data.savedWords).toEqual([{ id: 'w1' }]);
    expect(data.truncated).toEqual({});

    // The user select must not request passwordHash; session/device/
    // subscription/transaction/oauth/media selects exclude secret fields.
    const userSelect = JSON.stringify(prisma.user.findFirst.mock.calls[0]);
    expect(userSelect).not.toContain('passwordHash');
    expect(JSON.stringify(prisma.session.findMany.mock.calls[0])).not.toContain('refreshTokenHash');
    expect(JSON.stringify(prisma.device.findMany.mock.calls[0])).not.toContain('pushToken');
    expect(JSON.stringify(prisma.transaction.findMany.mock.calls[0])).not.toContain('rawReceipt');
    expect(JSON.stringify(prisma.oAuthAccount.findMany.mock.calls[0])).not.toContain('providerUserId');
    expect(JSON.stringify(prisma.mediaAsset.findMany.mock.calls[0])).not.toContain('storageKey');
  });

  it('404s for a missing/deleted user', async () => {
    const prisma = mockPrisma();
    const service = new PrivacyService(prisma as never, undefined);
    await expect(service.exportData('nope')).rejects.toThrow('User not found');
  });
});

describe('consents', () => {
  it('defaults to opt-in false and derives latest state from the ledger', async () => {
    const prisma = mockPrisma();
    prisma.auditLog.findMany.mockResolvedValue([
      { action: 'consent.analytics.revoked', metadata: { policyVersion: 'v2' }, createdAt: new Date('2026-02-01') },
      { action: 'consent.analytics.granted', metadata: { policyVersion: 'v1' }, createdAt: new Date('2026-01-01') },
      { action: 'consent.aiProcessing.granted', metadata: { policyVersion: 'v2' }, createdAt: new Date('2026-02-01') },
    ] as never);
    const service = new PrivacyService(prisma as never, undefined);
    const result = await service.getConsents('u1');
    expect(result.consents.analytics).toMatchObject({ granted: false, policyVersion: 'v2' });
    expect(result.consents.aiProcessing.granted).toBe(true);
    expect(result.consents.marketing).toMatchObject({ granted: false, updatedAt: null });
  });

  it('writes ledger rows on update', async () => {
    const prisma = mockPrisma();
    const service = new PrivacyService(prisma as never, undefined);
    await service.updateConsents('u1', { consents: { analytics: true }, policyVersion: 'v3' });
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 'u1', action: 'consent.analytics.granted',
        entityType: 'consent', metadata: { policyVersion: 'v3' },
      }),
    });
  });
});

describe('deleteAccount', () => {
  it('revokes sessions, anonymises community content, schedules purge', async () => {
    const prisma = mockPrisma();
    prisma.user.findFirst.mockResolvedValue({ id: 'u1' } as never);
    const queue = { enqueue: jest.fn(async () => true) };
    const service = new PrivacyService(prisma as never, queue as never);
    const result = await service.deleteAccount('u1', { confirm: 'DELETE' });

    expect(result).toMatchObject({ deleted: true, graceDays: 30, purgeScheduled: true, sessionsRevoked: 2 });
    expect(prisma.session.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { revokedAt: expect.any(Date) } }),
    );
    expect(prisma.communityMessage.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ body: ANONYMISED_BODY }) }),
    );
    expect(prisma.profile.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ displayName: DELETED_USER_LABEL, visibility: 'private' }) }),
    );
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: 'deleted' }) }),
    );
    expect(queue.enqueue).toHaveBeenCalledWith(
      'privacy', 'purge-account', { userId: 'u1' },
      expect.objectContaining({ jobId: 'purge:u1', delayMs: 30 * 24 * 60 * 60 * 1000 }),
    );
  });

  it('honestly reports purgeScheduled:false when the queue is unavailable', async () => {
    const prisma = mockPrisma();
    prisma.user.findFirst.mockResolvedValue({ id: 'u1' } as never);
    const queue = { enqueue: jest.fn(async () => false) };
    const service = new PrivacyService(prisma as never, queue as never);
    const result = await service.deleteAccount('u1', { confirm: 'DELETE' });
    expect(result.purgeScheduled).toBe(false);
    expect(result.purgeNote).toContain('purgeDueAccounts');
  });
});

describe('purge', () => {
  it('purgeDueAccounts anonymises due accounts and keeps billing tombstone', async () => {
    const prisma = mockPrisma();
    prisma.user.findMany
      .mockResolvedValueOnce([{ id: 'u1' }] as never)
      .mockResolvedValueOnce([] as never);
    const service = new PrivacyService(prisma as never, undefined);
    const result = await service.purgeDueAccounts(new Date('2026-03-01'));
    expect(result.purgedUserIds).toEqual(['u1']);
    expect(prisma.aiConversation.deleteMany).toHaveBeenCalled();
    expect(prisma.session.deleteMany).toHaveBeenCalled();
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: expect.objectContaining({ email: null, phone: null, passwordHash: null }),
    });
    // Billing rows are retained (legal retention), not deleted.
    expect(prisma.transaction.deleteMany).not.toHaveBeenCalled();
    expect(prisma.subscription.deleteMany).not.toHaveBeenCalled();
  });
});

describe('preferences', () => {
  it('reads and updates profile privacy preferences', async () => {
    const prisma = mockPrisma();
    prisma.profile.findUnique.mockResolvedValue({
      visibility: 'public', progressSharing: 'friends', messagingPolicy: 'everyone',
      locale: 'fa-IR', timezone: 'Asia/Tehran', nativeLanguage: 'fa',
    } as never);
    prisma.profile.update.mockResolvedValue({ visibility: 'private' } as never);
    const service = new PrivacyService(prisma as never, undefined);
    await expect(service.getPreferences('u1')).resolves.toMatchObject({ visibility: 'public' });
    await service.updatePreferences('u1', { visibility: 'private' });
    expect(prisma.profile.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1' }, data: { visibility: 'private' } }),
    );
  });
});
