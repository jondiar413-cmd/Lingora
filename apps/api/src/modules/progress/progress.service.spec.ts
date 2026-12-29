jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
jest.mock('@lingora/shared', () => ({
  calculateStreak: (dates: string[], today: string) => {
    const set = new Set(dates);
    let streak = 0;
    const d = new Date(`${today}T00:00:00Z`);
    if (!set.has(today)) d.setUTCDate(d.getUTCDate() - 1);
    while (set.has(d.toISOString().slice(0, 10))) {
      streak++;
      d.setUTCDate(d.getUTCDate() - 1);
    }
    return streak;
  },
  // Planned Phase 4 shared gamification logic (reference behaviour).
  evaluateAchievements: (stats: any, unlocked: string[] = []) => {
    const catalog: Array<[string, string, number]> = [
      ['streak-3', 'streakDays', 3], ['streak-7', 'streakDays', 7],
      ['streak-30', 'streakDays', 30], ['streak-100', 'streakDays', 100],
      ['lessons-1', 'lessonsCompleted', 1], ['lessons-10', 'lessonsCompleted', 10],
      ['lessons-50', 'lessonsCompleted', 50], ['lessons-100', 'lessonsCompleted', 100],
      ['words-50', 'wordsLearned', 50], ['words-250', 'wordsLearned', 250],
      ['words-1000', 'wordsLearned', 1000],
      ['xp-100', 'totalXp', 100], ['xp-1000', 'totalXp', 1000],
      ['xp-5000', 'totalXp', 5000], ['xp-10000', 'totalXp', 10000],
      ['exams-1', 'examsCompleted', 1], ['exams-5', 'examsCompleted', 5],
      ['exams-20', 'examsCompleted', 20],
    ];
    const newlyEarned = catalog
      .filter(([id, metric, threshold]) => !unlocked.includes(id) && (stats[metric] ?? 0) >= threshold)
      .map(([id]) => ({ id }));
    return { earned: newlyEarned, newlyEarned, xpAwarded: 0, progress: [] };
  },
}), { virtual: false });

import { ProgressService, mondayOf } from './progress.service';

function makePrisma() {
  return {
    dailyActivity: {
      upsert: jest.fn(async ({ create }: any) => ({ id: 'da1', ...create })),
      findMany: jest.fn().mockResolvedValue([]),
      aggregate: jest.fn().mockResolvedValue({
        _sum: { xpEarned: 0, minutesStudied: 0, lessonsDone: 0, reviewsDone: 0 },
      }),
      groupBy: jest.fn().mockResolvedValue([]),
    },
    skillProgress: { findMany: jest.fn().mockResolvedValue([]) },
    userAchievement: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'ua1', ...create })),
    },
    achievement: {
      upsert: jest.fn(async ({ create }: any) => ({ id: `ach-${create.slug}`, ...create })),
    },
    examAttempt: { count: jest.fn().mockResolvedValue(0) },
    savedWord: { count: jest.fn().mockResolvedValue(0) },
    weeklyGoal: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'wg1', ...create })),
    },
    profile: {
      findUnique: jest.fn().mockResolvedValue({ dailyGoalXp: 50 }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    friend: { findMany: jest.fn().mockResolvedValue([]) },
    block: { findMany: jest.fn().mockResolvedValue([]) },
    periodChallenge: {
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'pc1', ...create })),
    },
  };
}

describe('achievements on activity', () => {
  it('awards newly-earned achievements once and returns them', async () => {
    const prisma = makePrisma();
    prisma.dailyActivity.aggregate.mockResolvedValue({
      _sum: { xpEarned: 150, minutesStudied: 60, lessonsDone: 3, reviewsDone: 10 },
    });
    prisma.dailyActivity.findMany.mockResolvedValue([
      { date: new Date('2026-01-03T00:00:00Z') },
      { date: new Date('2026-01-02T00:00:00Z') },
      { date: new Date('2026-01-01T00:00:00Z') },
    ]);
    const svc = new ProgressService(prisma as never);
    const result = await svc.recordActivity('me', {
      xpEarned: 50, minutesStudied: 20, lessonsDone: 1, reviewsDone: 5, date: '2026-01-03',
    });
    expect(result.newlyUnlocked.map((a: any) => a.slug))
      .toEqual(['streak-3', 'lessons-1', 'xp-100']);
    expect(prisma.userAchievement.upsert).toHaveBeenCalledTimes(3);
  });

  it('does not re-award already unlocked achievements', async () => {
    const prisma = makePrisma();
    prisma.dailyActivity.aggregate.mockResolvedValue({
      _sum: { xpEarned: 150, minutesStudied: 0, lessonsDone: 0, reviewsDone: 0 },
    });
    prisma.userAchievement.findMany.mockResolvedValue([
      { achievement: { slug: 'lessons-1' } },
      { achievement: { slug: 'xp-100' } },
    ]);
    const svc = new ProgressService(prisma as never);
    const { newlyUnlocked } = await svc.awardAchievements('me', '2026-01-03');
    expect(newlyUnlocked).toEqual([]);
    expect(prisma.userAchievement.upsert).not.toHaveBeenCalled();
  });
});

describe('weekly goals', () => {
  it('mondayOf normalises to Monday; goal returns targets + progress', async () => {
    expect(mondayOf('2026-01-01')).toBe('2025-12-29'); // Thursday -> Monday
    const prisma = makePrisma();
    prisma.weeklyGoal.findUnique.mockResolvedValue({
      targetXp: 400, targetMinutes: 200, targetLessons: 10,
    });
    prisma.dailyActivity.aggregate.mockResolvedValue({
      _sum: { xpEarned: 120, minutesStudied: 45, lessonsDone: 2 },
    });
    const svc = new ProgressService(prisma as never);
    await expect(svc.weeklyGoal('me', '2026-01-01')).resolves.toMatchObject({
      weekStart: '2025-12-29', targetXp: 400, isCustom: true,
      progress: { xp: 120, minutes: 45, lessons: 2 },
    });
  });
});

describe('privacy-aware leaderboard', () => {
  it('global board hides non-public sharing and blocked users', async () => {
    const prisma = makePrisma();
    prisma.dailyActivity.groupBy.mockResolvedValue([
      { userId: 'pub', _sum: { xpEarned: 300 } },
      { userId: 'friends-only', _sum: { xpEarned: 250 } },
      { userId: 'blocked', _sum: { xpEarned: 200 } },
      { userId: 'me', _sum: { xpEarned: 100 } },
    ]);
    prisma.block.findMany.mockResolvedValue([{ blockerId: 'me', blockedId: 'blocked' }]);
    prisma.profile.findMany.mockResolvedValue([
      { userId: 'pub', displayName: 'Pub', avatarUrl: null, progressSharing: 'public' },
      { userId: 'friends-only', displayName: 'F', avatarUrl: null, progressSharing: 'friends' },
      { userId: 'me', displayName: 'Me', avatarUrl: null, progressSharing: 'private' },
    ]);
    const svc = new ProgressService(prisma as never);
    const board = await svc.leaderboard('me', 'weekly', 'global', '2026-01-03');
    expect(board.entries.map((e) => e.userId)).toEqual(['pub', 'me']);
    expect(board.entries[1]).toMatchObject({ isMe: true, rank: 2 });
  });

  it('friends board includes friends who share with friends', async () => {
    const prisma = makePrisma();
    prisma.dailyActivity.groupBy.mockResolvedValue([
      { userId: 'friend', _sum: { xpEarned: 300 } },
      { userId: 'stranger', _sum: { xpEarned: 250 } },
      { userId: 'me', _sum: { xpEarned: 100 } },
    ]);
    prisma.friend.findMany.mockResolvedValue([{ requesterId: 'me', addresseeId: 'friend' }]);
    prisma.profile.findMany.mockResolvedValue([
      { userId: 'friend', displayName: 'Friend', avatarUrl: null, progressSharing: 'friends' },
      { userId: 'stranger', displayName: 'S', avatarUrl: null, progressSharing: 'public' },
      { userId: 'me', displayName: 'Me', avatarUrl: null, progressSharing: 'friends' },
    ]);
    const svc = new ProgressService(prisma as never);
    const board = await svc.leaderboard('me', 'all-time', 'friends', '2026-01-03');
    expect(board.entries.map((e) => e.userId)).toEqual(['friend', 'me']);
  });
});

describe('daily/weekly challenges', () => {
  it('lists deterministic challenges with progress and claim state', async () => {
    const prisma = makePrisma();
    prisma.dailyActivity.aggregate.mockResolvedValue({ _sum: { xpEarned: 60, reviewsDone: 4, lessonsDone: 2 } });
    const svc = new ProgressService(prisma as never);
    const list = await svc.challenges('me', '2026-01-03');
    expect(list.map((c) => c.id)).toContain('daily:2026-01-03:xp');
    expect(list[0]).toMatchObject({ target: 50, progress: 60, completed: true, rewardClaimed: false });
  });

  it('claiming a completed challenge awards XP once; incomplete is 409', async () => {
    const prisma = makePrisma();
    prisma.dailyActivity.aggregate.mockResolvedValue({
      _sum: { xpEarned: 60, minutesStudied: 0, lessonsDone: 0, reviewsDone: 0 },
    });
    const svc = new ProgressService(prisma as never);
    await expect(svc.claimChallenge('me', 'daily:2026-01-03:xp', '2026-01-03'))
      .resolves.toMatchObject({ rewardXp: 10, alreadyClaimed: false });
    expect(prisma.periodChallenge.upsert).toHaveBeenCalled();
    // Reward XP recorded into today's activity.
    expect(prisma.dailyActivity.upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ xpEarned: { increment: 10 } }),
    }));

    prisma.periodChallenge.findUnique.mockResolvedValue({ rewardClaimedAt: new Date() });
    await expect(svc.claimChallenge('me', 'daily:2026-01-03:xp', '2026-01-03'))
      .resolves.toMatchObject({ alreadyClaimed: true });

    prisma.dailyActivity.aggregate.mockResolvedValue({ _sum: { reviewsDone: 2 } });
    await expect(svc.claimChallenge('me', 'daily:2026-01-03:reviews', '2026-01-03'))
      .rejects.toMatchObject({ code: 'CHALLENGE_INCOMPLETE' });
  });
});
