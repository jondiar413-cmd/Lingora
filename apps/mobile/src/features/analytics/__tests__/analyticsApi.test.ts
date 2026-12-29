jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => undefined) },
}));

import { localAnalytics, normalizeAnalytics } from '../analyticsApi';

describe('normalizeAnalytics', () => {
  it('normalizes the /analytics/progress payload', () => {
    const r = normalizeAnalytics({
      data: {
        range: { from: '2026-01-01', to: '2026-01-07', days: 7 },
        totals: { xp: 150, minutes: 50, activeDays: 2, lessonsCompleted: 4, examsCompleted: 1 },
        skillTrends: [{
          skill: 'grammar', mastery: 0.6, xp: 200, level: 'A2',
          points: [{ date: '2026-01-06', scorePercent: 70, attempts: 2 }],
        }],
        activityHeatmap: [{ date: '2026-01-07', xp: 100, minutes: 30, intensity: 4 }],
        wordsLearned: {
          total: 5, savedWords: 3, flashcards: 2,
          byDay: [{ date: '2026-01-07', count: 1, cumulative: 5 }],
        },
        history: [{ id: 'e1', kind: 'exam', date: '2026-01-07T11:00:00Z', scorePercent: 75 }],
      },
    });
    expect(r).toMatchObject({
      source: 'server', rangeDays: 7,
      totals: { xp: 150, activeDays: 2 },
      wordsLearned: { total: 5 },
    });
    expect(r?.skillTrends[0]?.points[0]?.scorePercent).toBe(70);
    expect(r?.history[0]?.kind).toBe('exam');
  });

  it('returns null for unusable payloads instead of fake charts', () => {
    expect(normalizeAnalytics(null)).toBeNull();
    expect(normalizeAnalytics({ data: { hello: 'world' } })).toBeNull();
  });

  it('clamps heat intensity and drops dateless rows', () => {
    const r = normalizeAnalytics({
      data: {
        totals: { xp: 1 },
        activityHeatmap: [
          { date: '2026-01-07', xp: 1, intensity: 99 },
          { xp: 5, intensity: 2 },
        ],
      },
    });
    expect(r?.activityHeatmap).toHaveLength(1);
    expect(r?.activityHeatmap[0]?.intensity).toBe(4);
  });
});

describe('localAnalytics fallback', () => {
  it('uses only real on-device values and labels itself local', () => {
    const today = new Date().toISOString().slice(0, 10);
    const r = localAnalytics({
      xp: 120, minutesToday: 6, activeDates: [today],
      skillProgress: { grammar: 0.45 }, completedLessons: 3, days: 7,
    });
    expect(r.source).toBe('local');
    expect(r.totals).toMatchObject({ xp: 120, minutes: 6, activeDays: 1, lessonsCompleted: 3 });
    expect(r.activityHeatmap).toHaveLength(7);
    // No invented per-day XP history.
    expect(r.activityHeatmap.every((d) => d.xp === 0)).toBe(true);
    expect(r.wordsLearned.total).toBe(0);
    expect(r.history).toEqual([]);
  });
});
