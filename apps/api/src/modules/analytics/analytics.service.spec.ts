jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

import {
  AnalyticsService, analyticsQuerySchema, dateRange, heatIntensity,
} from './analytics.service';

function makePrisma(overrides: Record<string, unknown> = {}) {
  return {
    dailyActivity: { findMany: jest.fn().mockResolvedValue([]) },
    skillProgress: { findMany: jest.fn().mockResolvedValue([]) },
    attempt: { findMany: jest.fn().mockResolvedValue([]) },
    examAttempt: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    savedWord: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    flashcard: {
      findMany: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(0),
    },
    lessonProgress: { count: jest.fn().mockResolvedValue(0) },
    ...overrides,
  };
}

describe('analytics helpers', () => {
  it('builds an inclusive date range ending today', () => {
    expect(dateRange('2026-01-03', 3)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03']);
  });
  it('heat intensity is 0 for no activity and scales to 4', () => {
    expect(heatIntensity(0, 100)).toBe(0);
    expect(heatIntensity(10, 0)).toBe(0);
    expect(heatIntensity(100, 100)).toBe(4);
    expect(heatIntensity(1, 100)).toBe(1);
  });
  it('query schema defaults days and rejects bad dates', () => {
    expect(analyticsQuerySchema.parse({ today: '2026-01-03' }).days).toBe(30);
    expect(() => analyticsQuerySchema.parse({ today: '03/01/2026' })).toThrow();
    expect(() => analyticsQuerySchema.parse({ today: '2026-01-03', days: 3 })).toThrow();
  });
});

describe('AnalyticsService.progress (mocked Prisma, no live DB)', () => {
  it('returns honest zeroes/empty series for a learner with no data', async () => {
    const svc = new AnalyticsService(makePrisma() as never);
    const r = await svc.progress('me', { today: '2026-01-07', days: 7 });
    expect(r.totals).toMatchObject({ xp: 0, minutes: 0, activeDays: 0 });
    expect(r.activityHeatmap).toHaveLength(7);
    expect(r.activityHeatmap.every((d) => d.intensity === 0)).toBe(true);
    expect(r.skillTrends).toEqual([]);
    expect(r.wordsLearned.total).toBe(0);
    expect(r.history).toEqual([]);
  });

  it('aggregates heatmap, skill trends, words and history from rows', async () => {
    const prisma = makePrisma();
    prisma.dailyActivity.findMany.mockResolvedValue([
      { date: new Date('2026-01-06T00:00:00Z'), xpEarned: 50, minutesStudied: 20, lessonsDone: 1, reviewsDone: 5 },
      { date: new Date('2026-01-07T00:00:00Z'), xpEarned: 100, minutesStudied: 30, lessonsDone: 2, reviewsDone: 0 },
    ]);
    prisma.skillProgress.findMany.mockResolvedValue([
      { skill: 'grammar', xp: 200, mastery: 0.6, level: 'A2', updatedAt: new Date() },
    ]);
    prisma.attempt.findMany.mockResolvedValue([
      { id: 'a1', createdAt: new Date('2026-01-06T10:00:00Z'), scorePercent: 80, exercise: { skill: 'grammar' } },
      { id: 'a2', createdAt: new Date('2026-01-06T12:00:00Z'), scorePercent: 60, exercise: { skill: 'grammar' } },
      { id: 'a3', createdAt: new Date('2026-01-07T09:00:00Z'), scorePercent: 90, exercise: null },
    ]);
    prisma.examAttempt.findMany.mockResolvedValue([
      { id: 'e1', submittedAt: new Date('2026-01-07T11:00:00Z'), scorePercent: 75, exam: { title: 'A2 mock', skill: 'reading' } },
    ]);
    prisma.examAttempt.count.mockResolvedValue(1);
    prisma.savedWord.findMany.mockResolvedValue([{ createdAt: new Date('2026-01-06T08:00:00Z') }]);
    prisma.savedWord.count.mockResolvedValue(3);
    prisma.flashcard.findMany.mockResolvedValue([
      { createdAt: new Date('2026-01-07T08:00:00Z'), repetitions: 4, intervalDays: 30 },
    ]);
    prisma.flashcard.count.mockResolvedValue(2);
    prisma.lessonProgress.count.mockResolvedValue(4);

    const svc = new AnalyticsService(prisma as never);
    const r = await svc.progress('me', { today: '2026-01-07', days: 7 });

    expect(r.range).toEqual({ from: '2026-01-01', to: '2026-01-07', days: 7 });
    expect(r.totals).toMatchObject({ xp: 150, minutes: 50, activeDays: 2, lessonsCompleted: 4, examsCompleted: 1 });
    expect(r.activityHeatmap.at(-1)).toMatchObject({ date: '2026-01-07', xp: 100, intensity: 4 });
    const grammar = r.skillTrends.find((s) => s.skill === 'grammar');
    expect(grammar).toMatchObject({ mastery: 0.6, xp: 200, level: 'A2' });
    expect(grammar?.points).toEqual([{ date: '2026-01-06', scorePercent: 70, attempts: 2 }]);
    expect(r.wordsLearned).toMatchObject({ total: 5, savedWords: 3, flashcards: 2, matureFlashcardsInRange: 1 });
    expect(r.wordsLearned.byDay.at(-1)).toEqual({ date: '2026-01-07', count: 1, cumulative: 5 });
    expect(r.history.map((h) => h.id)).toEqual(['e1', 'a3', 'a2', 'a1']);
    expect(r.history[0]).toMatchObject({ kind: 'exam', title: 'A2 mock', scorePercent: 75 });
  });
});
