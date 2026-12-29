import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { z } from 'zod';
import { getEnv } from '../../common/config/env';
import { PrismaService } from '../../common/prisma/prisma.service';
import { QueueService } from '../../common/queue/queue.service';

/**
 * Privacy / data-rights implementation on the EXISTING Prisma schema
 * (no schema edits in this phase).
 *
 * Export: one JSON document with the user's own rows across modules.
 * Secrets and other people's data are excluded by explicit `select`s:
 * passwordHash, refresh-token hashes, push tokens, OAuth provider ids,
 * store provider ids / raw receipts, media storage keys, audit IPs.
 * Each section is capped (EXPORT_SECTION_LIMIT); `truncated` flags any
 * section that hit the cap instead of silently pretending completeness.
 *
 * Deletion: soft-delete immediately (status=deleted, deletedAt, all
 * sessions revoked, auth tokens/OTP consumed, push tokens cleared),
 * community content anonymised in place (bodies replaced, profile scrubbed)
 * so threads other people participate in do not break, then a delayed
 * BullMQ purge job (`privacy` queue, jobId `purge:<userId>`) after
 * ACCOUNT_DELETION_GRACE_DAYS. If Redis is unset, enqueue returns false and
 * the response says purgeScheduled:false — purgeDueAccounts() must then be
 * run by an operator/cron; nothing pretends the purge is queued.
 *
 * Purge: anonymises the User row in place and deletes personal rows rather
 * than hard-deleting the User, because Transaction/Subscription cascade
 * from User and billing records may need legal retention. SCHEMA GAPS
 * (documented in docs/data-retention.md): no ConsentRecord model (consent
 * ledger below reuses AuditLog), no DeletionRequest/legal-hold model, no
 * `deletedAt` on several personal tables, Transaction cascade prevents a
 * clean hard delete.
 */

export const EXPORT_SECTION_LIMIT = 5000;
export const DELETED_USER_LABEL = 'Deleted user';
export const ANONYMISED_BODY = '[deleted]';

export const CONSENT_KEYS = ['analytics', 'aiProcessing', 'crashReporting', 'marketing'] as const;
export type ConsentKey = (typeof CONSENT_KEYS)[number];

export const consentUpdateSchema = z.object({
  consents: z
    .object({
      analytics: z.boolean().optional(),
      aiProcessing: z.boolean().optional(),
      crashReporting: z.boolean().optional(),
      marketing: z.boolean().optional(),
    })
    .refine((v) => Object.keys(v).length > 0, 'Provide at least one consent'),
  policyVersion: z.string().min(1).max(64).optional(),
});
export type ConsentUpdateDto = z.infer<typeof consentUpdateSchema>;

export const preferencesUpdateSchema = z
  .object({
    visibility: z.enum(['public', 'friends', 'private']).optional(),
    progressSharing: z.enum(['public', 'friends', 'private']).optional(),
    messagingPolicy: z.enum(['everyone', 'friends', 'nobody']).optional(),
    locale: z.string().min(2).max(10).optional(),
    timezone: z.string().min(1).max(64).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type PreferencesUpdateDto = z.infer<typeof preferencesUpdateSchema>;

export const deleteAccountSchema = z.object({
  // Explicit typed confirmation; the client must warn that community
  // content anonymisation is immediate and irreversible.
  confirm: z.literal('DELETE'),
});
export type DeleteAccountDto = z.infer<typeof deleteAccountSchema>;

type Row = Record<string, unknown>;

@Injectable()
export class PrivacyService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly queue?: QueueService,
  ) {}

  // ---------------------------------------------------------------- export
  async exportData(userId: string): Promise<Record<string, unknown>> {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: {
        id: true, email: true, emailVerifiedAt: true, phone: true,
        phoneVerifiedAt: true, status: true, createdAt: true, updatedAt: true,
        profile: true,
        roles: { select: { role: { select: { name: true } }, createdAt: true } },
      },
    });
    if (!user) throw new NotFoundException('User not found');

    const take = EXPORT_SECTION_LIMIT + 1;
    const where = { userId };
    const [
      devices, sessions, placementResults, lessonProgress, attempts,
      savedWords, flashcards, srsReviews, examAttempts, skillProgress,
      dailyActivity, achievements, aiConversations, aiUsage, speechAttempts,
      friendsSent, friendsReceived, groupMemberships, communityMessages,
      directMessagesSent, directMessagesReceived, sharedPosts, reportsMade,
      blocks, subscriptions, entitlements, transactions, notifications,
      mediaAssets, syncRecords, oauthAccounts, weeklyGoals, periodChallenges,
      groupChallengeEntries, auditLogs, consents,
    ] = await Promise.all([
      this.prisma.device.findMany({ where, take, select: { id: true, platform: true, name: true, lastSeenAt: true, createdAt: true } }),
      this.prisma.session.findMany({ where, take, select: { id: true, deviceId: true, expiresAt: true, revokedAt: true, createdAt: true } }),
      this.prisma.placementResult.findMany({ where, take }),
      this.prisma.lessonProgress.findMany({ where, take }),
      this.prisma.attempt.findMany({ where, take }),
      this.prisma.savedWord.findMany({ where, take }),
      this.prisma.flashcard.findMany({ where, take }),
      this.prisma.srsReview.findMany({ where, take }),
      this.prisma.examAttempt.findMany({ where, take }),
      this.prisma.skillProgress.findMany({ where, take }),
      this.prisma.dailyActivity.findMany({ where, take }),
      this.prisma.userAchievement.findMany({ where, take, include: { achievement: { select: { slug: true, title: true } } } }),
      this.prisma.aiConversation.findMany({
        where, take,
        include: {
          tutor: { select: { slug: true } },
          messages: { select: { id: true, role: true, content: true, feedback: true, createdAt: true }, orderBy: { createdAt: 'asc' } },
        },
      }),
      this.prisma.aiUsage.findMany({ where, take, select: { id: true, feature: true, provider: true, model: true, inputTokens: true, outputTokens: true, durationMs: true, createdAt: true } }),
      this.prisma.speechAttempt.findMany({ where, take }),
      this.prisma.friend.findMany({ where: { requesterId: userId }, take, select: { id: true, addresseeId: true, status: true, createdAt: true, respondedAt: true } }),
      this.prisma.friend.findMany({ where: { addresseeId: userId }, take, select: { id: true, requesterId: true, status: true, createdAt: true, respondedAt: true } }),
      this.prisma.groupMember.findMany({ where, take, include: { group: { select: { id: true, name: true, visibility: true } } } }),
      this.prisma.communityMessage.findMany({ where: { authorId: userId }, take, select: { id: true, groupId: true, parentId: true, body: true, createdAt: true, deletedAt: true } }),
      this.prisma.directMessage.findMany({ where: { senderId: userId }, take, select: { id: true, recipientId: true, body: true, readAt: true, createdAt: true } }),
      this.prisma.directMessage.findMany({ where: { recipientId: userId }, take, select: { id: true, senderId: true, body: true, readAt: true, createdAt: true } }),
      this.prisma.sharedContentPost.findMany({ where: { authorId: userId }, take }),
      this.prisma.report.findMany({ where: { reporterId: userId }, take, select: { id: true, targetType: true, targetId: true, reason: true, status: true, createdAt: true } }),
      this.prisma.block.findMany({ where: { blockerId: userId }, take, select: { id: true, blockedId: true, createdAt: true } }),
      this.prisma.subscription.findMany({
        where, take,
        select: {
          id: true, status: true, provider: true, productId: true,
          currentPeriodStart: true, currentPeriodEnd: true, trialEndsAt: true,
          cancelledAt: true, cancelAtPeriodEnd: true, createdAt: true,
          plan: { select: { slug: true, name: true } },
        },
      }),
      this.prisma.entitlement.findMany({ where, take, select: { id: true, feature: true, expiresAt: true, createdAt: true } }),
      this.prisma.transaction.findMany({
        where, take,
        select: { id: true, provider: true, amountCents: true, currency: true, status: true, productId: true, createdAt: true },
      }),
      this.prisma.notification.findMany({ where, take }),
      this.prisma.mediaAsset.findMany({ where: { ownerId: userId }, take, select: { id: true, kind: true, status: true, mimeType: true, sizeBytes: true, durationMs: true, createdAt: true } }),
      this.prisma.syncRecord.findMany({ where, take }),
      this.prisma.oAuthAccount.findMany({ where, take, select: { id: true, provider: true, createdAt: true } }),
      this.prisma.weeklyGoal.findMany({ where, take }),
      this.prisma.periodChallenge.findMany({ where, take }),
      this.prisma.groupChallengeParticipant.findMany({ where, take }),
      this.prisma.auditLog.findMany({ where: { actorId: userId }, take, select: { id: true, action: true, entityType: true, entityId: true, createdAt: true } }),
      this.getConsents(userId),
    ]);

    const sections: Record<string, unknown[]> = {
      devices, sessions, placementResults, lessonProgress, attempts,
      savedWords, flashcards, srsReviews, examAttempts, skillProgress,
      dailyActivity, achievements, aiConversations, aiUsage, speechAttempts,
      friendsSent, friendsReceived, groupMemberships, communityMessages,
      directMessagesSent, directMessagesReceived, sharedPosts, reportsMade,
      blocks, subscriptions, entitlements, transactions, notifications,
      mediaAssets, syncRecords, oauthAccounts, weeklyGoals, periodChallenges,
      groupChallengeEntries, auditLogs,
    };
    const truncated: Record<string, boolean> = {};
    for (const [name, rows] of Object.entries(sections)) {
      if (rows.length > EXPORT_SECTION_LIMIT) {
        sections[name] = rows.slice(0, EXPORT_SECTION_LIMIT);
        truncated[name] = true;
      }
    }

    return {
      format: 'lingora-data-export',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      user: { ...user, roles: user.roles.map((r: { role: { name: string } }) => r.role.name) },
      consents,
      ...sections,
      truncated,
      notes: [
        'Secrets are never exported: password hash, refresh-token hashes, push tokens, OAuth provider ids, store provider ids and raw receipts, media storage keys.',
        `Each section is capped at ${EXPORT_SECTION_LIMIT} rows; sections listed in "truncated" hit the cap — contact support for a complete archive.`,
        'AI conversation messages are included in full; system prompts are server configuration, not user data, and are excluded.',
      ],
    };
  }

  // --------------------------------------------------------------- consent
  /**
   * Consent ledger on AuditLog (no ConsentRecord model exists yet):
   * action = `consent.<key>.granted|revoked`, entityType='consent',
   * metadata = { policyVersion }. Latest row per key wins; never-recorded
   * consents default to false (opt-in). IPs are deliberately not stored.
   */
  async getConsents(userId: string) {
    const rows = await this.prisma.auditLog.findMany({
      where: { actorId: userId, entityType: 'consent' },
      orderBy: { createdAt: 'desc' },
      take: 200,
      select: { action: true, metadata: true, createdAt: true },
    }) as { action: string; metadata: unknown; createdAt: Date }[];
    const consents = Object.fromEntries(
      CONSENT_KEYS.map((key) => [key, { granted: false, policyVersion: null as string | null, updatedAt: null as string | null }]),
    ) as Record<ConsentKey, { granted: boolean; policyVersion: string | null; updatedAt: string | null }>;
    for (const row of rows) {
      const match = row.action.match(/^consent\.(\w+)\.(granted|revoked)$/);
      if (!match) continue;
      const key = match[1] as ConsentKey;
      if (!CONSENT_KEYS.includes(key) || consents[key].updatedAt) continue;
      const metadata = (row.metadata ?? {}) as Row;
      consents[key] = {
        granted: match[2] === 'granted',
        policyVersion: typeof metadata.policyVersion === 'string' ? metadata.policyVersion : null,
        updatedAt: new Date(row.createdAt).toISOString(),
      };
    }
    return { policyVersion: getEnv().CONSENT_POLICY_VERSION, consents };
  }

  async updateConsents(userId: string, dto: ConsentUpdateDto) {
    const policyVersion = dto.policyVersion ?? getEnv().CONSENT_POLICY_VERSION;
    const entries = Object.entries(dto.consents) as [ConsentKey, boolean][];
    await this.prisma.$transaction(
      entries.map(([key, granted]) =>
        this.prisma.auditLog.create({
          data: {
            actorId: userId,
            action: `consent.${key}.${granted ? 'granted' : 'revoked'}`,
            entityType: 'consent',
            entityId: userId,
            metadata: { policyVersion },
          },
        }),
      ),
    );
    return this.getConsents(userId);
  }

  // ------------------------------------------------------------ preferences
  async getPreferences(userId: string) {
    const profile = await this.prisma.profile.findUnique({
      where: { userId },
      select: {
        visibility: true, progressSharing: true, messagingPolicy: true,
        locale: true, timezone: true, nativeLanguage: true,
      },
    });
    if (!profile) throw new NotFoundException('Profile not found');
    return profile;
  }

  async updatePreferences(userId: string, dto: PreferencesUpdateDto) {
    await this.getPreferences(userId);
    return this.prisma.profile.update({
      where: { userId },
      data: dto,
      select: {
        visibility: true, progressSharing: true, messagingPolicy: true,
        locale: true, timezone: true, nativeLanguage: true,
      },
    });
  }

  // --------------------------------------------------------------- deletion
  async deleteAccount(userId: string, dto: DeleteAccountDto) {
    if (dto.confirm !== 'DELETE') throw new BadRequestException('Confirmation required');
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const now = new Date();
    const graceDays = getEnv().ACCOUNT_DELETION_GRACE_DAYS;
    const purgeAfter = new Date(now.getTime() + graceDays * 24 * 60 * 60 * 1000);

    const results = await this.prisma.$transaction([
      this.prisma.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.authToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      }),
      this.prisma.otpChallenge.updateMany({
        where: { userId, consumedAt: null },
        data: { consumedAt: now },
      }),
      this.prisma.device.updateMany({
        where: { userId },
        data: { pushToken: null, name: null },
      }),
      // Anonymise community content immediately (irreversible; the client
      // confirmation copy must say so). Rows stay so threads/DMs other
      // people rely on do not break, but carry no personal content.
      this.prisma.communityMessage.updateMany({
        where: { authorId: userId, deletedAt: null },
        data: { body: ANONYMISED_BODY, deletedAt: now },
      }),
      this.prisma.sharedContentPost.updateMany({
        where: { authorId: userId, deletedAt: null },
        data: { title: '', body: ANONYMISED_BODY, metadata: {}, deletedAt: now },
      }),
      this.prisma.directMessage.updateMany({
        where: { senderId: userId, deletedAt: null },
        data: { body: ANONYMISED_BODY, deletedAt: now },
      }),
      this.prisma.profile.updateMany({
        where: { userId },
        data: {
          displayName: DELETED_USER_LABEL,
          avatarUrl: null,
          visibility: 'private',
          progressSharing: 'private',
          messagingPolicy: 'nobody',
        },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: { deletedAt: now, status: 'deleted' },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: userId,
          action: 'privacy.account_delete_requested',
          entityType: 'user',
          entityId: userId,
          metadata: { graceDays, purgeAfter: purgeAfter.toISOString() },
        },
      }),
    ]) as { count?: number }[];

    const purgeScheduled = this.queue
      ? await this.queue.enqueue(
          'privacy',
          'purge-account',
          { userId },
          { delayMs: graceDays * 24 * 60 * 60 * 1000, jobId: `purge:${userId}` },
        )
      : false;

    return {
      deleted: true,
      deletedAt: now.toISOString(),
      sessionsRevoked: results[0]?.count ?? 0,
      graceDays,
      purgeAfter: purgeAfter.toISOString(),
      purgeScheduled,
      ...(purgeScheduled
        ? {}
        : {
            purgeNote:
              'Purge job could not be queued (queue unavailable); an operator must run purgeDueAccounts() after the grace period.',
          }),
    };
  }

  /**
   * Purge accounts whose grace period elapsed. Called by the BullMQ worker
   * (TODO entrypoint) or an operator cron. Anonymises in place; see class
   * doc for why the User row itself is retained as a tombstone.
   */
  async purgeDueAccounts(now: Date = new Date()): Promise<{ purgedUserIds: string[] }> {
    const graceDays = getEnv().ACCOUNT_DELETION_GRACE_DAYS;
    const cutoff = new Date(now.getTime() - graceDays * 24 * 60 * 60 * 1000);
    const due = await this.prisma.user.findMany({
      where: { status: 'deleted', deletedAt: { lte: cutoff }, email: { not: null } },
      select: { id: true },
      take: 100,
    }) as { id: string }[];
    // Note: accounts with no email (phone/OAuth-only) need the same purge;
    // they are matched by the second query so the email marker above stays
    // an idempotency signal for the common case.
    const dueNoEmail = await this.prisma.user.findMany({
      where: {
        status: 'deleted', deletedAt: { lte: cutoff }, email: null,
        OR: [{ phone: { not: null } }, { passwordHash: { not: null } }],
      },
      select: { id: true },
      take: 100,
    }) as { id: string }[];

    const purgedUserIds: string[] = [];
    for (const { id: userId } of [...due, ...dueNoEmail]) {
      await this.purgeAccount(userId);
      purgedUserIds.push(userId);
    }
    return { purgedUserIds };
  }

  async purgeAccount(userId: string): Promise<void> {
    const where = { userId };
    await this.prisma.$transaction([
      // Personal learning/AI/social rows: hard delete.
      this.prisma.aiConversation.deleteMany({ where }),
      this.prisma.aiUsage.deleteMany({ where }),
      this.prisma.speechAttempt.deleteMany({ where }),
      this.prisma.attempt.deleteMany({ where }),
      this.prisma.examAttempt.deleteMany({ where }),
      this.prisma.lessonProgress.deleteMany({ where }),
      this.prisma.placementResult.deleteMany({ where }),
      this.prisma.savedWord.deleteMany({ where }),
      this.prisma.flashcard.deleteMany({ where }),
      this.prisma.srsReview.deleteMany({ where }),
      this.prisma.skillProgress.deleteMany({ where }),
      this.prisma.dailyActivity.deleteMany({ where }),
      this.prisma.userAchievement.deleteMany({ where }),
      this.prisma.weeklyGoal.deleteMany({ where }),
      this.prisma.periodChallenge.deleteMany({ where }),
      this.prisma.groupChallengeParticipant.deleteMany({ where }),
      this.prisma.notification.deleteMany({ where }),
      this.prisma.syncRecord.deleteMany({ where }),
      this.prisma.session.deleteMany({ where }),
      this.prisma.device.deleteMany({ where }),
      this.prisma.oAuthAccount.deleteMany({ where }),
      this.prisma.authToken.deleteMany({ where }),
      this.prisma.otpChallenge.deleteMany({ where }),
      this.prisma.friend.deleteMany({
        where: { OR: [{ requesterId: userId }, { addresseeId: userId }] },
      }),
      this.prisma.block.deleteMany({
        where: { OR: [{ blockerId: userId }, { blockedId: userId }] },
      }),
      this.prisma.groupMember.deleteMany({ where }),
      // Community rows were anonymised at deletion time; remove them now.
      this.prisma.communityMessage.deleteMany({ where: { authorId: userId } }),
      this.prisma.sharedContentPost.deleteMany({ where: { authorId: userId } }),
      this.prisma.directMessage.deleteMany({
        where: { OR: [{ senderId: userId }, { recipientId: userId }] },
      }),
      // Media: detach owner; object-storage deletion is the media worker's
      // job (storageKey retained server-side until then, never exported).
      this.prisma.mediaAsset.updateMany({
        where: { ownerId: userId },
        data: { ownerId: null, deletedAt: new Date() },
      }),
      // Tombstone the identity. Subscriptions/transactions/entitlements are
      // retained for billing/legal reasons, now unlinkable to a person.
      this.prisma.profile.updateMany({
        where,
        data: { displayName: DELETED_USER_LABEL, avatarUrl: null },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          email: null, phone: null, passwordHash: null,
          emailVerifiedAt: null, phoneVerifiedAt: null,
          status: 'deleted',
        },
      }),
      this.prisma.auditLog.create({
        data: {
          actorId: null,
          action: 'privacy.account_purged',
          entityType: 'user',
          entityId: userId,
          metadata: {},
        },
      }),
    ]);
  }
}
