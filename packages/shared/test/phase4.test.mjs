// Phase 4 shared logic tests, against the built dist (see shared.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateIeltsBand, roundIeltsBand, ieltsOverallBand, estimateIeltsResult,
  estimateToeflSectionScore, estimateToeflResult, scoreExam,
  examDeadline, examRemainingSeconds, isExamExpired,
  deriveSubscriptionState, isEntitled, isSubscriptionEntitled,
  nextRenewalAt, daysUntilRenewal, renewalReminderAt, isRenewalReminderDue,
  compareSyncRecords, resolveConflict, mergeSyncQueue, mergeSyncQueues,
  retryBackoffMs, retryBackoffSchedule,
  ACHIEVEMENTS, evaluateAchievements, earnedAchievementIds, weeklyGoalProgress,
  filterLeaderboard, CHALLENGE_TEMPLATES, challengeForDate,
  dailyChallengeForDate, weeklyChallengeForDate, dateKeyUtc, isoWeekKey,
  VISIBILITY_LEVELS, isVisibilityLevel, canViewProfile, canMessage,
  normalizeMessagePolicy, canViewSharedContent,
} from '../dist/esm/index.js';

test('IELTS band estimation from raw scores', () => {
  assert.equal(estimateIeltsBand(40, 40, 'listening'), 9);
  assert.equal(estimateIeltsBand(39, 40), 9);
  assert.equal(estimateIeltsBand(37, 40), 8.5);
  assert.equal(estimateIeltsBand(30, 40, 'reading'), 7);
  assert.equal(estimateIeltsBand(23, 40), 6);
  assert.equal(estimateIeltsBand(15, 20), 7); // ratio scales to shorter sections
  assert.equal(estimateIeltsBand(0, 40), 0);
  assert.equal(estimateIeltsBand(50, 40), 9); // clamped
  assert.equal(estimateIeltsBand(5, 0), 0);
  // Writing/speaking raw values on a 0-9 scale are already bands.
  assert.equal(estimateIeltsBand(6.5, 9, 'writing'), 6.5);
  assert.equal(estimateIeltsBand(6.3, 9, 'speaking'), 6.5);
});

test('IELTS overall band: average rounded to nearest half, clamped', () => {
  assert.equal(roundIeltsBand(6.25), 6.5); // .25 rounds up
  assert.equal(roundIeltsBand(6.75), 7); // .75 rounds up
  assert.equal(roundIeltsBand(6.24), 6);
  assert.equal(roundIeltsBand(11), 9);
  assert.equal(roundIeltsBand(-1), 0);
  assert.equal(ieltsOverallBand([7, 6.5, 6, 6.5]), 6.5);
  assert.equal(ieltsOverallBand({ listening: 8, reading: 7, writing: 6, speaking: 7 }), 7);
  assert.equal(ieltsOverallBand([]), 0);
  const result = estimateIeltsResult({
    listening: { rawScore: 35, total: 40 },
    reading: { rawScore: 30, total: 40 },
    writing: { rawScore: 6.5, total: 9 },
    speaking: { rawScore: 7, total: 9 },
  });
  assert.deepEqual(result.sections, { listening: 8, reading: 7, writing: 6.5, speaking: 7 });
  assert.equal(result.overall, 7);
});

test('TOEFL scaled score estimation', () => {
  assert.equal(estimateToeflSectionScore(40, 40), 30);
  assert.equal(estimateToeflSectionScore(20, 40), 15);
  assert.equal(estimateToeflSectionScore(0, 40), 0);
  assert.equal(estimateToeflSectionScore(10, 0), 0);
  const result = estimateToeflResult({
    reading: { rawScore: 36, total: 40 },
    listening: { rawScore: 30, total: 40 },
    speaking: { rawScore: 24, total: 30 },
    writing: { rawScore: 27, total: 30 },
  });
  assert.deepEqual(result.sections, { reading: 27, listening: 23, speaking: 24, writing: 27 });
  assert.equal(result.total, 101);
  assert.ok(result.total <= 120);
});

test('generic exam scoring with per-skill breakdown and weaknesses', () => {
  const r = scoreExam([
    { questionId: '1', skill: 'listening', selectedOptionId: 'a', correctOptionId: 'a' },
    { questionId: '2', skill: 'listening', selectedOptionId: 'b', correctOptionId: 'a' },
    { questionId: '3', skill: 'reading', correct: true },
    { questionId: '4', skill: 'reading', correct: true },
    { questionId: '5', skill: 'grammar', selectedOptionId: null, correctOptionId: 'a' },
  ]);
  assert.equal(r.total, 5);
  assert.equal(r.correct, 3);
  assert.equal(r.incorrect, 1);
  assert.equal(r.unanswered, 1);
  assert.equal(r.percent, 60);
  assert.deepEqual(r.bySkill.listening, { skill: 'listening', total: 2, correct: 1, percent: 50 });
  assert.deepEqual(r.weakSkills, ['grammar', 'listening']); // weakest first
  // Custom threshold: only grammar (0%) is below 50.
  assert.deepEqual(scoreExam([
    { skill: 'listening', correct: true }, { skill: 'listening', correct: false },
    { skill: 'grammar', correct: false },
  ], { weaknessThresholdPercent: 50 }).weakSkills, ['grammar']);
  assert.deepEqual(scoreExam([]), {
    total: 0, correct: 0, incorrect: 0, unanswered: 0, percent: 0,
    bySkill: {}, weaknesses: [], weakSkills: [],
  });
});

test('exam timer helpers', () => {
  const start = new Date('2026-01-01T10:00:00Z');
  assert.equal(examDeadline(start, 3600).toISOString(), '2026-01-01T11:00:00.000Z');
  assert.equal(examRemainingSeconds(start, 3600, new Date('2026-01-01T10:30:00Z')), 1800);
  assert.equal(examRemainingSeconds(start, 3600, new Date('2026-01-01T12:00:00Z')), 0);
  assert.equal(isExamExpired(start, 3600, new Date('2026-01-01T10:59:59Z')), false);
  // Expired at the deadline instant itself.
  assert.equal(isExamExpired(start, 3600, new Date('2026-01-01T11:00:00Z')), true);
  assert.equal(isExamExpired('not-a-date', 3600, start), true);
});

const NOW = new Date('2026-01-15T12:00:00Z');
const FUTURE = '2026-02-15T12:00:00Z';
const PAST = '2026-01-01T12:00:00Z';

test('subscription lifecycle states', () => {
  assert.equal(deriveSubscriptionState(null, NOW), 'none');
  assert.equal(deriveSubscriptionState({}, NOW), 'none');
  assert.equal(deriveSubscriptionState({ status: 'free' }, NOW), 'none');
  assert.equal(deriveSubscriptionState({ status: 'trialing', trialEndsAt: FUTURE }, NOW), 'trial');
  assert.equal(deriveSubscriptionState({ status: 'trialing', trialEndsAt: PAST }, NOW), 'expired');
  assert.equal(deriveSubscriptionState(
    { status: 'trialing', trialEndsAt: PAST, currentPeriodEnd: FUTURE }, NOW), 'active');
  assert.equal(deriveSubscriptionState({ status: 'active', currentPeriodEnd: FUTURE }, NOW), 'active');
  assert.equal(deriveSubscriptionState({ status: 'active', currentPeriodEnd: PAST }, NOW), 'expired');
  // Boundary: period end instant is no longer entitled.
  assert.equal(deriveSubscriptionState(
    { status: 'active', currentPeriodEnd: NOW.toISOString() }, NOW), 'expired');
  assert.equal(deriveSubscriptionState({ status: 'active' }, NOW), 'active'); // open-ended grant
  // Cancelled but paid time remains.
  assert.equal(deriveSubscriptionState(
    { status: 'active', cancelledAt: PAST, currentPeriodEnd: FUTURE }, NOW), 'cancelled_active');
  assert.equal(deriveSubscriptionState(
    { status: 'cancelled', currentPeriodEnd: PAST }, NOW), 'expired');
  assert.equal(deriveSubscriptionState(
    { status: 'trialing', cancelledAt: PAST, trialEndsAt: FUTURE }, NOW), 'cancelled_active');
  // Past-due inside grace stays entitled even after period end.
  assert.equal(deriveSubscriptionState(
    { status: 'past_due', currentPeriodEnd: PAST, graceEndsAt: FUTURE }, NOW), 'grace');
  assert.equal(deriveSubscriptionState(
    { status: 'past_due', currentPeriodEnd: PAST, graceEndsAt: PAST }, NOW), 'expired');
  assert.equal(deriveSubscriptionState({ status: 'expired', currentPeriodEnd: FUTURE }, NOW), 'expired');
});

test('subscription entitlement + renewal helpers', () => {
  for (const state of ['trial', 'active', 'grace', 'cancelled_active']) {
    assert.equal(isEntitled(state), true, state);
  }
  assert.equal(isEntitled('expired'), false);
  assert.equal(isEntitled('none'), false);
  assert.equal(isSubscriptionEntitled({ status: 'active', currentPeriodEnd: FUTURE }, NOW), true);
  assert.equal(isSubscriptionEntitled(null, NOW), false);

  const active = { status: 'active', currentPeriodEnd: FUTURE };
  assert.equal(nextRenewalAt(active, NOW).toISOString(), '2026-02-15T12:00:00.000Z');
  assert.equal(daysUntilRenewal(active, NOW), 31);
  assert.equal(nextRenewalAt({ status: 'trialing', trialEndsAt: FUTURE }, NOW).toISOString(),
    '2026-02-15T12:00:00.000Z');
  assert.equal(nextRenewalAt({ ...active, cancelledAt: PAST }, NOW), null); // no renewal
  assert.equal(nextRenewalAt({ status: 'active', currentPeriodEnd: PAST }, NOW), null);
  assert.equal(renewalReminderAt(active, 3, NOW).toISOString(), '2026-02-12T12:00:00.000Z');
  assert.equal(isRenewalReminderDue(active, new Date('2026-02-13T12:00:00Z'), 3), true);
  assert.equal(isRenewalReminderDue(active, NOW, 3), false);
  assert.equal(isRenewalReminderDue(active, new Date('2026-02-16T12:00:00Z'), 3), false);
});

const rec = (overrides) => ({
  entityType: 'flashcard', entityId: 'f1',
  updatedAt: '2026-01-01T10:00:00Z', data: { front: 'hola' }, ...overrides,
});

test('sync conflict: version beats timestamp, then last writer wins', () => {
  const local = rec({ version: 3, updatedAt: '2026-01-01T09:00:00Z' });
  const remote = rec({ version: 2, updatedAt: '2026-01-01T11:00:00Z' });
  assert.deepEqual(resolveConflict(local, remote), { winner: 'local', record: local, reason: 'version' });
  assert.equal(resolveConflict(remote, local).winner, 'remote');

  const older = rec({ updatedAt: '2026-01-01T09:00:00Z' });
  const newer = rec({ updatedAt: '2026-01-01T11:00:00Z' });
  assert.deepEqual(resolveConflict(older, newer), { winner: 'remote', record: newer, reason: 'updated-at' });
  assert.ok(compareSyncRecords(newer, older) > 0);
  assert.ok(compareSyncRecords(older, newer) < 0);
  // Exact tie: remote (server) is authoritative.
  const tieA = rec({}); const tieB = rec({});
  assert.equal(compareSyncRecords(tieA, tieB), 0);
  assert.deepEqual(resolveConflict(tieA, tieB), { winner: 'remote', record: tieB, reason: 'tie' });
});

test('sync conflict: delete vs upsert', () => {
  const upsert = rec({ updatedAt: '2026-01-01T10:00:00Z' });
  // Delete at the same instant wins (no resurrection by an equally-old copy).
  const tombstone = rec({ deleted: true, deletedAt: '2026-01-01T10:00:00Z', data: null });
  assert.deepEqual(resolveConflict(upsert, tombstone),
    { winner: 'remote', record: tombstone, reason: 'delete' });
  assert.equal(resolveConflict(tombstone, upsert).winner, 'local');
  // A strictly newer upsert re-creates the entity.
  const recreated = rec({ updatedAt: '2026-01-01T12:00:00Z' });
  assert.equal(resolveConflict(recreated, tombstone).winner, 'local');
  // A strictly newer delete beats an older upsert.
  const laterDelete = rec({ operation: 'delete', updatedAt: '2026-01-01T13:00:00Z' });
  assert.equal(resolveConflict(recreated, laterDelete).winner, 'remote');
});

test('sync queue merge dedupes by entity keeping the latest', () => {
  const queue = [
    rec({ entityId: 'a', updatedAt: '2026-01-01T09:00:00Z', data: 1 }),
    rec({ entityId: 'b', updatedAt: '2026-01-01T09:00:00Z', data: 2 }),
    rec({ entityId: 'a', updatedAt: '2026-01-01T11:00:00Z', data: 3 }),
    rec({ entityId: 'a', updatedAt: '2026-01-01T10:00:00Z', data: 4 }), // older: dropped
    rec({ entityType: 'note', entityId: 'a', updatedAt: '2026-01-01T09:00:00Z', data: 5 }),
  ];
  const merged = mergeSyncQueue(queue);
  assert.deepEqual(merged.map((i) => [i.entityType, i.entityId, i.data]), [
    ['flashcard', 'a', 3], ['flashcard', 'b', 2], ['note', 'a', 5],
  ]);
  const across = mergeSyncQueues(
    [rec({ entityId: 'a', version: 1 })],
    [rec({ entityId: 'a', version: 2 }), rec({ entityId: 'c', version: 1 })],
  );
  assert.deepEqual(across.map((i) => [i.entityId, i.version]), [['a', 2], ['c', 1]]);
  assert.deepEqual(mergeSyncQueue([]), []);
});

test('retry backoff schedule', () => {
  assert.equal(retryBackoffMs(0), 1000);
  assert.equal(retryBackoffMs(1), 2000);
  assert.equal(retryBackoffMs(3), 8000);
  assert.equal(retryBackoffMs(20), 60_000); // capped
  assert.deepEqual(retryBackoffSchedule(4), [1000, 2000, 4000, 8000]);
  assert.deepEqual(retryBackoffSchedule(3, { baseMs: 500, factor: 3, maxMs: 2000 }),
    [500, 1500, 2000]);
  // Deterministic jitter from a caller-supplied random value.
  assert.equal(retryBackoffMs(0, { jitterRatio: 0.5, randomValue: 1 }), 1500);
  assert.equal(retryBackoffMs(0, { jitterRatio: 0.5, randomValue: 0 }), 500);
  assert.equal(retryBackoffMs(0, { jitterRatio: 0.5, randomValue: 0.5 }), 1000);
  assert.deepEqual(retryBackoffSchedule(0), []);
});

test('achievements: definitions, awarding, progress', () => {
  assert.ok(ACHIEVEMENTS.length >= 15);
  assert.equal(new Set(ACHIEVEMENTS.map((a) => a.id)).size, ACHIEVEMENTS.length);
  const stats = { streakDays: 7, lessonsCompleted: 12, wordsLearned: 40, totalXp: 1200, examsCompleted: 1 };
  const result = evaluateAchievements(stats, ['streak-3', 'lessons-1']);
  assert.deepEqual(result.earned.map((a) => a.id),
    ['streak-3', 'streak-7', 'lessons-1', 'lessons-10', 'xp-100', 'xp-1000', 'exams-1']);
  assert.deepEqual(result.newlyEarned.map((a) => a.id),
    ['streak-7', 'lessons-10', 'xp-100', 'xp-1000', 'exams-1']);
  assert.equal(result.xpAwarded, 50 + 50 + 10 + 50 + 30);
  const words = result.progress.find((p) => p.achievement.id === 'words-50');
  assert.deepEqual(
    { current: words.current, percent: words.progressPercent, earned: words.earned },
    { current: 40, percent: 80, earned: false },
  );
  assert.deepEqual(earnedAchievementIds({}), []);
  assert.deepEqual(earnedAchievementIds({ streakDays: 100 }),
    ['streak-3', 'streak-7', 'streak-30', 'streak-100']);
});

test('weekly goal progress', () => {
  assert.deepEqual(weeklyGoalProgress(3, 5),
    { completed: 3, goal: 5, remaining: 2, percent: 60, met: false });
  assert.deepEqual(weeklyGoalProgress(7, 5),
    { completed: 7, goal: 5, remaining: 0, percent: 100, met: true });
  assert.deepEqual(weeklyGoalProgress(0, 0),
    { completed: 0, goal: 0, remaining: 0, percent: 100, met: true });
});

test('leaderboard privacy: opt-in only, anonymised others, own row kept', () => {
  const entries = [
    { userId: 'u1', displayName: 'Ana', score: 900, leaderboardOptIn: true },
    { userId: 'u2', displayName: 'Ben', score: 1200, leaderboardOptIn: false },
    { userId: 'u3', displayName: 'Cid', xp: 900, leaderboardOptIn: true },
    { userId: 'me', displayName: 'Me', score: 100, leaderboardOptIn: false },
  ];
  const rows = filterLeaderboard(entries, { currentUserId: 'me' });
  assert.deepEqual(rows.map((r) => [r.rank, r.userId, r.score]),
    [[1, 'u1', 900], [1, 'u3', 900], [3, 'me', 100]]); // tied rank, u2 excluded
  assert.equal(rows[2].isCurrentUser, true);
  assert.equal(rows[2].displayName, 'Me');

  const anonymised = filterLeaderboard(entries, { currentUserId: 'me', includeAnonymous: true });
  assert.equal(anonymised.length, 4);
  assert.deepEqual(
    { rank: anonymised[0].rank, name: anonymised[0].displayName, anon: anonymised[0].anonymous },
    { rank: 1, name: 'Anonymous learner', anon: true },
  );
  assert.ok(!anonymised.some((r) => r.displayName === 'Ben' || r.userId === 'u2'));
  assert.equal(filterLeaderboard(entries, { limit: 1 }).length, 1);
});

test('daily/weekly challenge rotation is deterministic by date seed', () => {
  const a = dailyChallengeForDate('2026-01-15');
  assert.deepEqual(a, dailyChallengeForDate(new Date('2026-01-15T23:59:00Z')));
  assert.equal(a.period, 'daily');
  assert.equal(a.periodKey, '2026-01-15');
  assert.ok(CHALLENGE_TEMPLATES.some((t) => t.id === a.id));
  // Rotation actually varies across a fortnight.
  const ids = new Set(Array.from({ length: 14 }, (_, i) =>
    dailyChallengeForDate(`2026-01-${String(i + 1).padStart(2, '0')}`).id));
  assert.ok(ids.size > 1);

  const weekly = weeklyChallengeForDate('2026-01-15');
  assert.equal(weekly.period, 'weekly');
  assert.equal(weekly.periodKey, isoWeekKey('2026-01-15'));
  assert.deepEqual(weekly, weeklyChallengeForDate('2026-01-12')); // same ISO week (Mon)
  const template = CHALLENGE_TEMPLATES.find((t) => t.id === weekly.id);
  assert.equal(weekly.target, template.target * 5);
  assert.equal(challengeForDate('2026-01-15', 'daily').id, a.id);
  assert.equal(dateKeyUtc('2026-01-15'), '2026-01-15');
  assert.equal(isoWeekKey('2026-01-01'), '2026-W01');
  assert.equal(isoWeekKey('2023-01-01'), '2022-W52'); // belongs to prior ISO year
  assert.throws(() => dailyChallengeForDate('not-a-date'), RangeError);
});

test('profile visibility', () => {
  const target = (profileVisibility) => ({ userId: 'target', profileVisibility });
  assert.equal(canViewProfile('target', target('private')), true); // self
  assert.equal(canViewProfile('viewer', target('private'), 'friend'), false);
  assert.equal(canViewProfile('viewer', target('friends'), 'friend'), true);
  assert.equal(canViewProfile('viewer', target('friends'), 'stranger'), false);
  assert.equal(canViewProfile('viewer', target('public')), true);
  assert.equal(canViewProfile(null, target('public')), true); // signed-out
  assert.equal(canViewProfile(null, target('friends'), 'friend'), true);
  // Missing visibility fails closed; blocks override public.
  assert.equal(canViewProfile('viewer', { userId: 'target' }, 'friend'), false);
  assert.equal(canViewProfile('viewer', target('public'), 'blocked'), false);
  assert.equal(canViewProfile('viewer', target('public'), { hasBlockedTarget: true }), false);
});

test('message policy', () => {
  const target = (messagePolicy) => ({ userId: 'target', messagePolicy });
  assert.equal(canMessage('viewer', target('public')), true);
  assert.equal(canMessage(null, target('public')), false); // signed-out
  assert.equal(canMessage('viewer', target('friends-only'), 'friend'), true);
  assert.equal(canMessage('viewer', target('friends-only'), 'stranger'), false);
  assert.equal(canMessage('viewer', target('nobody'), 'friend'), false);
  assert.equal(canMessage('target', target('public')), false); // not yourself
  assert.equal(canMessage('viewer', target('public'), 'blocked'), false);
  // Default policy is friends-only; aliases normalise.
  assert.equal(canMessage('viewer', { userId: 'target' }, 'friend'), true);
  assert.equal(canMessage('viewer', { userId: 'target' }), false);
  assert.equal(normalizeMessagePolicy('everyone'), 'public');
  assert.equal(normalizeMessagePolicy('friends'), 'friends-only');
  assert.equal(normalizeMessagePolicy(undefined), 'friends-only');
});

test('shared content visibility levels', () => {
  assert.deepEqual([...VISIBILITY_LEVELS], ['private', 'friends', 'group', 'public']);
  assert.equal(isVisibilityLevel('group'), true);
  assert.equal(isVisibilityLevel('everyone'), false);
  const content = (visibility) => ({ ownerId: 'owner', visibility, groupId: 'g1' });
  assert.equal(canViewSharedContent('owner', content('private')), true);
  assert.equal(canViewSharedContent('viewer', content('private'), 'friend'), false);
  assert.equal(canViewSharedContent('viewer', content('friends'), 'friend'), true);
  assert.equal(canViewSharedContent('viewer', content('friends'), 'group-member'), false);
  assert.equal(canViewSharedContent('viewer', content('group'), 'group-member'), true);
  assert.equal(canViewSharedContent('viewer', content('group'), { isFriend: true }), false);
  assert.equal(canViewSharedContent('viewer', content('group'),
    { isFriend: true, isGroupMember: true }), true);
  assert.equal(canViewSharedContent(null, content('public')), true);
  assert.equal(canViewSharedContent('viewer', content('public'), 'blocked'), false);
  // Missing/unknown visibility fails closed to private.
  assert.equal(canViewSharedContent('viewer', { ownerId: 'owner' }, 'friend'), false);
  assert.equal(canViewSharedContent('viewer', content('everyone'), 'friend'), false);
});
