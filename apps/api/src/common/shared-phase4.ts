import * as shared from '@lingora/shared';

/**
 * Phase 4 pure logic lives in @lingora/shared (exam-scoring,
 * subscription-lifecycle, sync-conflict, gamification, community-privacy) so
 * client and server agree. Those exports are landing in parallel with this
 * API work, so this adapter:
 *   1. declares the exact signatures the API expects (type-safe locally),
 *   2. calls the shared implementation when it is present and returns a
 *      recognisable result,
 *   3. otherwise falls back to the small local implementation below, so the
 *      API builds/tests before the shared build is published.
 * Once shared ships, the fallbacks are dead code and can be deleted; the
 * call sites do not change.
 *
 * Shared signatures (packages/shared/src/{exam-scoring,subscription-lifecycle,
 * sync-conflict,gamification,community-privacy}.ts):
 *   estimateIeltsBand(rawScore, total): number               // 0..9
 *   estimateToeflSectionScore(rawScore, total): number       // 0..30
 *   deriveSubscriptionState(record, now?): SubscriptionState
 *   isEntitled(state): boolean
 *   resolveConflict(local, remote): { winner: 'local' | 'remote', ... }
 *   evaluateAchievements(stats, alreadyEarnedIds?): { newlyEarned: [{id}] }
 *   canViewProfile(viewer, target, relationship?): boolean
 *   canMessage(viewer, target, relationship?): boolean
 */

export type SubscriptionState =
  | 'none' | 'trial' | 'active' | 'grace' | 'cancelled_active' | 'expired';

export interface SubscriptionLifecycleInput {
  status?: string | null;
  trialEndsAt?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
  graceEndsAt?: Date | string | null;
  cancelAtPeriodEnd?: boolean | null;
  cancelledAt?: Date | string | null;
  now?: Date;
}

export interface SyncVersion {
  version?: number | null;
  clientVersion?: number | null;
  serverVersion?: number | null;
  updatedAt?: Date | string | null;
  clientUpdatedAt?: Date | string | null;
  deleted?: boolean;
}

export interface AchievementStats {
  totalXp: number;
  streakDays: number;
  lessonsDone: number;
  reviewsDone: number;
  examsDone: number;
  minutesStudied: number;
  wordsLearned: number;
}

export interface PrivacyInput {
  viewerId: string;
  targetId: string;
  visibility?: string | null; // public | friends | private
  messagingPolicy?: string | null; // everyone | friends | nobody
  isFriend?: boolean;
  /** Viewer blocked target, or target blocked viewer: either blocks contact. */
  isBlocked?: boolean;
}

interface Phase4Shared {
  estimateIeltsBand?: (rawScore: number, total: number) => unknown;
  estimateToeflSectionScore?: (rawScore: number, total: number) => unknown;
  deriveSubscriptionState?: (record: Record<string, unknown>, now: Date) => unknown;
  isEntitled?: (state: string) => unknown;
  resolveConflict?: (local: Record<string, unknown>, remote: Record<string, unknown>) => unknown;
  evaluateAchievements?: (stats: Record<string, number>, alreadyEarnedIds: string[]) => unknown;
  canViewProfile?: (viewer: string, target: Record<string, unknown>, relationship: Record<string, unknown>) => unknown;
  canMessage?: (viewer: string, target: Record<string, unknown>, relationship: Record<string, unknown>) => unknown;
}

const phase4 = shared as unknown as Phase4Shared;

function tryShared<T>(fn: (() => unknown) | undefined, accept: (v: unknown) => T | undefined): T | undefined {
  if (!fn) return undefined;
  try {
    return accept(fn());
  } catch {
    return undefined; // signature drift must not 500 the API; fallback applies
  }
}

const asNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const asBoolean = (v: unknown): boolean | undefined =>
  typeof v === 'boolean' ? v : undefined;

function clampPercent(scorePercent: number): number {
  return Math.max(0, Math.min(100, scorePercent));
}

/** IELTS-style band estimate (not an official conversion table). */
export function ieltsBand(scorePercent: number): number {
  const fromShared = tryShared(
    phase4.estimateIeltsBand && (() => phase4.estimateIeltsBand!(clampPercent(scorePercent), 100)), asNumber);
  if (fromShared !== undefined) return Math.max(0, Math.min(9, fromShared));
  // Rough linear estimate in half-band steps; labelled an estimate in APIs.
  return Math.round((clampPercent(scorePercent) / 100) * 9 * 2) / 2;
}

/** TOEFL-style scaled estimate on the 0-120 total scale. */
export function toeflScaled(scorePercent: number): number {
  const fromShared = tryShared(
    phase4.estimateToeflSectionScore
      && (() => phase4.estimateToeflSectionScore!(clampPercent(scorePercent), 100)), asNumber);
  // Shared helper scores one section (0-30); the API reports the 0-120 total.
  if (fromShared !== undefined) return Math.max(0, Math.min(120, Math.round(fromShared) * 4));
  return Math.round((clampPercent(scorePercent) / 100) * 120);
}

function toTime(v: Date | string | null | undefined): number | null {
  if (!v) return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

const STATES: SubscriptionState[] = ['none', 'trial', 'active', 'grace', 'cancelled_active', 'expired'];

export function deriveSubscriptionState(input: SubscriptionLifecycleInput): SubscriptionState {
  const fromShared = tryShared(
    phase4.deriveSubscriptionState && (() => phase4.deriveSubscriptionState!({
      status: input.status, trialEndsAt: input.trialEndsAt,
      currentPeriodEnd: input.currentPeriodEnd, graceEndsAt: input.graceEndsAt,
      cancelledAt: input.cancelledAt
        ?? (input.cancelAtPeriodEnd ? new Date(0) : null),
    }, input.now ?? new Date())),
    (v) => {
      const raw = typeof v === 'string' ? v
        : v && typeof v === 'object' ? (v as { state?: unknown }).state : undefined;
      const state = raw === 'cancelled' ? 'cancelled_active' : raw;
      return STATES.includes(state as SubscriptionState) ? (state as SubscriptionState) : undefined;
    });
  if (fromShared) return fromShared;

  const now = (input.now ?? new Date()).getTime();
  const status = (input.status ?? '').toLowerCase();
  if (!status) return 'none';
  if (status === 'expired') return 'expired';
  const periodEnd = toTime(input.currentPeriodEnd);
  const graceEnd = toTime(input.graceEndsAt);
  const trialEnd = toTime(input.trialEndsAt);
  if (status === 'trialing' || status === 'trial') {
    if (trialEnd !== null && trialEnd <= now && (periodEnd === null || periodEnd <= now)) return 'expired';
    return 'trial';
  }
  if (status === 'past_due' || status === 'grace' || status === 'grace_period') {
    return graceEnd !== null && graceEnd > now ? 'grace' : 'expired';
  }
  if (status === 'cancelled' || status === 'canceled') {
    // Cancelled-but-paid-up keeps access until the period ends.
    return periodEnd !== null && periodEnd > now ? 'cancelled_active' : 'expired';
  }
  if (status === 'active') {
    if (periodEnd !== null && periodEnd <= now) {
      return graceEnd !== null && graceEnd > now ? 'grace' : 'expired';
    }
    return input.cancelAtPeriodEnd ? 'cancelled_active' : 'active';
  }
  return 'none';
}

export function isEntitled(input: SubscriptionLifecycleInput | SubscriptionState): boolean {
  const state = typeof input === 'string' ? input : deriveSubscriptionState(input);
  const fromShared = tryShared(
    phase4.isEntitled && (() => phase4.isEntitled!(state)), asBoolean);
  if (fromShared !== undefined) return fromShared;
  return state === 'trial' || state === 'active' || state === 'grace' || state === 'cancelled_active';
}

/**
 * Last-write-wins: higher version wins; ties break on the later timestamp;
 * an exact tie keeps the server (remote) copy so pushes are idempotent.
 */
export function resolveConflict(local: SyncVersion, remote: SyncVersion): 'local' | 'remote' {
  const toRecord = (v: SyncVersion) => ({
    entityType: '', entityId: '',
    version: v.clientVersion ?? v.version ?? null,
    updatedAt: v.clientUpdatedAt ?? v.updatedAt ?? new Date(0),
    deleted: v.deleted ?? false,
  });
  const fromShared = tryShared(
    phase4.resolveConflict && (() => phase4.resolveConflict!(toRecord(local), toRecord(remote))),
    (v) => {
      const winner = typeof v === 'string' ? v
        : v && typeof v === 'object' ? (v as { winner?: unknown }).winner : undefined;
      return winner === 'local' || winner === 'remote' ? winner : undefined;
    });
  if (fromShared) return fromShared;

  const localVersion = local.clientVersion ?? local.version ?? 0;
  const remoteVersion = remote.clientVersion ?? remote.version ?? remote.serverVersion ?? 0;
  if (localVersion !== remoteVersion) return localVersion > remoteVersion ? 'local' : 'remote';
  const localTime = toTime(local.clientUpdatedAt ?? local.updatedAt) ?? 0;
  const remoteTime = toTime(remote.clientUpdatedAt ?? remote.updatedAt) ?? 0;
  return localTime > remoteTime ? 'local' : 'remote';
}

export interface AchievementDefinition {
  slug: string;
  title: string;
  description: string;
  icon: string;
  xpReward: number;
  criteria: { type: keyof AchievementStats; threshold: number };
}

/** Catalog mirrored into the Achievement table on first award. */
export const ACHIEVEMENT_CATALOG: AchievementDefinition[] = [
  { slug: 'streak-3', title: 'Getting Warm', description: 'Reach a 3-day streak', icon: 'flame', xpReward: 20, criteria: { type: 'streakDays', threshold: 3 } },
  { slug: 'streak-7', title: 'One Week Strong', description: 'Reach a 7-day streak', icon: 'flame', xpReward: 50, criteria: { type: 'streakDays', threshold: 7 } },
  { slug: 'streak-30', title: 'Habit Formed', description: 'Reach a 30-day streak', icon: 'flame', xpReward: 200, criteria: { type: 'streakDays', threshold: 30 } },
  { slug: 'streak-100', title: 'Unstoppable', description: 'Reach a 100-day streak', icon: 'flame', xpReward: 1000, criteria: { type: 'streakDays', threshold: 100 } },
  { slug: 'lessons-1', title: 'First Steps', description: 'Complete your first lesson', icon: 'book', xpReward: 10, criteria: { type: 'lessonsDone', threshold: 1 } },
  { slug: 'lessons-10', title: 'On Your Way', description: 'Complete 10 lessons', icon: 'book', xpReward: 50, criteria: { type: 'lessonsDone', threshold: 10 } },
  { slug: 'lessons-50', title: 'Committed Learner', description: 'Complete 50 lessons', icon: 'book', xpReward: 250, criteria: { type: 'lessonsDone', threshold: 50 } },
  { slug: 'lessons-100', title: 'Century Scholar', description: 'Complete 100 lessons', icon: 'book', xpReward: 500, criteria: { type: 'lessonsDone', threshold: 100 } },
  { slug: 'words-50', title: 'Word Collector', description: 'Learn 50 words', icon: 'cards', xpReward: 30, criteria: { type: 'wordsLearned', threshold: 50 } },
  { slug: 'words-250', title: 'Vocabulary Builder', description: 'Learn 250 words', icon: 'cards', xpReward: 100, criteria: { type: 'wordsLearned', threshold: 250 } },
  { slug: 'words-1000', title: 'Lexicon Master', description: 'Learn 1000 words', icon: 'cards', xpReward: 500, criteria: { type: 'wordsLearned', threshold: 1000 } },
  { slug: 'xp-100', title: 'XP Rookie', description: 'Earn 100 total XP', icon: 'star', xpReward: 10, criteria: { type: 'totalXp', threshold: 100 } },
  { slug: 'xp-1000', title: 'XP Hunter', description: 'Earn 1000 total XP', icon: 'star', xpReward: 50, criteria: { type: 'totalXp', threshold: 1000 } },
  { slug: 'xp-5000', title: 'XP Veteran', description: 'Earn 5000 total XP', icon: 'star', xpReward: 200, criteria: { type: 'totalXp', threshold: 5000 } },
  { slug: 'xp-10000', title: 'XP Legend', description: 'Earn 10000 total XP', icon: 'trophy', xpReward: 500, criteria: { type: 'totalXp', threshold: 10000 } },
  { slug: 'exams-1', title: 'Exam Debut', description: 'Complete your first exam', icon: 'exam', xpReward: 30, criteria: { type: 'examsDone', threshold: 1 } },
  { slug: 'exams-5', title: 'Exam Regular', description: 'Complete 5 exams', icon: 'exam', xpReward: 100, criteria: { type: 'examsDone', threshold: 5 } },
  { slug: 'exams-20', title: 'Exam Pro', description: 'Complete 20 exams', icon: 'exam', xpReward: 400, criteria: { type: 'examsDone', threshold: 20 } },
];

/** Slugs newly earned by `stats` that are not already unlocked. */
export function evaluateAchievements(stats: AchievementStats, unlockedSlugs: string[] = []): string[] {
  const unlocked = new Set(unlockedSlugs);
  const fromShared = tryShared(
    phase4.evaluateAchievements && (() => phase4.evaluateAchievements!({
      streakDays: stats.streakDays, lessonsCompleted: stats.lessonsDone,
      wordsLearned: stats.wordsLearned, totalXp: stats.totalXp,
      examsCompleted: stats.examsDone,
    }, unlockedSlugs)),
    (v) => {
      const list = Array.isArray(v) ? v
        : v && typeof v === 'object' && Array.isArray((v as { newlyEarned?: unknown }).newlyEarned)
          ? (v as { newlyEarned: unknown[] }).newlyEarned : undefined;
      if (!list) return undefined;
      return list.map((item) => typeof item === 'string' ? item
        : item && typeof item === 'object'
          ? String((item as { id?: unknown; slug?: unknown }).id
            ?? (item as { slug?: unknown }).slug ?? '') : '')
        .filter(Boolean);
    });
  if (fromShared) return [...new Set(fromShared)].filter((slug) => !unlocked.has(slug));
  return ACHIEVEMENT_CATALOG
    .filter((a) => !unlocked.has(a.slug) && stats[a.criteria.type] >= a.criteria.threshold)
    .map((a) => a.slug);
}

export function canViewProfile(input: PrivacyInput): boolean {
  const fromShared = tryShared(
    phase4.canViewProfile && (() => phase4.canViewProfile!(
      input.viewerId,
      { userId: input.targetId, visibility: input.visibility ?? 'private' },
      { isFriend: Boolean(input.isFriend), blockedByTarget: Boolean(input.isBlocked) },
    )), asBoolean);
  if (fromShared !== undefined) return fromShared;
  if (input.viewerId === input.targetId) return true;
  if (input.isBlocked) return false;
  if (input.visibility === 'private') return false;
  if (input.visibility === 'friends') return Boolean(input.isFriend);
  return true;
}

export function canMessage(input: PrivacyInput): boolean {
  const fromShared = tryShared(
    phase4.canMessage && (() => phase4.canMessage!(
      input.viewerId,
      { userId: input.targetId, messagePolicy: input.messagingPolicy ?? 'friends-only' },
      { isFriend: Boolean(input.isFriend), blockedByTarget: Boolean(input.isBlocked) },
    )), asBoolean);
  if (fromShared !== undefined) return fromShared;
  if (input.viewerId === input.targetId) return false;
  if (input.isBlocked) return false;
  if (input.messagingPolicy === 'nobody') return false;
  if (input.messagingPolicy === 'friends') return Boolean(input.isFriend);
  if (input.visibility === 'private' && !input.isFriend) return false;
  return true;
}
