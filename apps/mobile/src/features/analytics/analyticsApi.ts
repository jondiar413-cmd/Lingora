import { api } from '../../lib/api';
import {
  asRecord, num, str, tryApi, unwrapData, type ApiResult,
} from '../../lib/apiResult';

/**
 * Dashboard analytics client for GET /analytics/progress?today=&days=
 * (implemented in apps/api/src/modules/analytics). Normalizer is defensive:
 * unknown/missing fields become zeroes/empty series, and the UI shows an
 * empty state instead of inventing chart points. Local fallback is built
 * only from real on-device store values and labeled local.
 */
export interface ActivityDay {
  date: string; xp: number; minutes: number; lessons: number;
  reviews: number; intensity: number;
}
export interface SkillTrend {
  skill: string; mastery: number | null; xp: number; level?: string;
  points: { date: string; scorePercent: number; attempts: number }[];
}
export interface HistoryItem {
  id: string; kind: string; date: string; title?: string;
  skill?: string; scorePercent?: number;
}
export interface ProgressAnalytics {
  source: 'server' | 'local';
  rangeDays: number;
  totals: {
    xp: number; minutes: number; lessons: number; reviews: number;
    activeDays: number; lessonsCompleted: number; examsCompleted: number;
  };
  skillTrends: SkillTrend[];
  activityHeatmap: ActivityDay[];
  wordsLearned: {
    total: number; savedWords: number; flashcards: number;
    byDay: { date: string; count: number; cumulative: number }[];
  };
  history: HistoryItem[];
}

function list(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.flatMap((v) => { const r = asRecord(v); return r ? [r] : []; })
    : [];
}

export function normalizeAnalytics(payload: unknown): ProgressAnalytics | null {
  const data = unwrapData(payload);
  if (!data) return null;
  const totals = asRecord(data.totals) ?? {};
  const words = asRecord(data.wordsLearned) ?? {};
  const range = asRecord(data.range) ?? {};
  const heatmap = list(data.activityHeatmap ?? data.activity).flatMap((d) => {
    const date = str(d.date);
    if (!date) return [];
    return [{
      date, xp: num(d.xp, d.xpEarned) ?? 0, minutes: num(d.minutes, d.minutesStudied) ?? 0,
      lessons: num(d.lessons, d.lessonsDone) ?? 0, reviews: num(d.reviews, d.reviewsDone) ?? 0,
      intensity: Math.max(0, Math.min(4, num(d.intensity) ?? 0)),
    }];
  });
  const hasAny = heatmap.length > 0 || list(data.skillTrends).length > 0
    || (num(totals.xp) ?? 0) > 0;
  if (!hasAny && !data.totals) return null;
  return {
    source: 'server',
    rangeDays: num(range.days) ?? (heatmap.length || 30),
    totals: {
      xp: num(totals.xp) ?? 0, minutes: num(totals.minutes) ?? 0,
      lessons: num(totals.lessons) ?? 0, reviews: num(totals.reviews) ?? 0,
      activeDays: num(totals.activeDays) ?? heatmap.filter((d) => d.xp > 0).length,
      lessonsCompleted: num(totals.lessonsCompleted) ?? 0,
      examsCompleted: num(totals.examsCompleted) ?? 0,
    },
    skillTrends: list(data.skillTrends ?? data.skills).flatMap((s) => {
      const skill = str(s.skill, s.name);
      if (!skill) return [];
      return [{
        skill,
        mastery: num(s.mastery) ?? null,
        xp: num(s.xp) ?? 0, level: str(s.level),
        points: list(s.points).flatMap((p) => {
          const date = str(p.date);
          const scorePercent = num(p.scorePercent, p.score);
          if (!date || scorePercent === undefined) return [];
          return [{ date, scorePercent, attempts: num(p.attempts) ?? 1 }];
        }),
      }];
    }),
    activityHeatmap: heatmap,
    wordsLearned: {
      total: num(words.total) ?? 0,
      savedWords: num(words.savedWords) ?? 0,
      flashcards: num(words.flashcards) ?? 0,
      byDay: list(words.byDay).flatMap((d) => {
        const date = str(d.date);
        if (!date) return [];
        return [{ date, count: num(d.count) ?? 0, cumulative: num(d.cumulative) ?? 0 }];
      }),
    },
    history: list(data.history).flatMap((h) => {
      const id = str(h.id); const date = str(h.date, h.createdAt);
      if (!id || !date) return [];
      return [{
        id, kind: str(h.kind, h.type) ?? 'attempt', date,
        title: str(h.title), skill: str(h.skill),
        scorePercent: num(h.scorePercent, h.score),
      }];
    }),
  };
}

/** Local fallback from real on-device values only (labeled local in UI). */
export function localAnalytics(input: {
  xp: number; minutesToday: number; activeDates: string[];
  skillProgress: Record<string, number>; completedLessons: number; days?: number;
}): ProgressAnalytics {
  const days = input.days ?? 30;
  const today = new Date();
  const active = new Set(input.activeDates);
  const heatmap: ActivityDay[] = Array.from({ length: days }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (days - 1 - i));
    const date = d.toISOString().slice(0, 10);
    const isToday = i === days - 1;
    return {
      date,
      // Per-day XP/minutes are not tracked on-device; only today + active
      // flags are real, so other days report 0 rather than invented values.
      xp: 0, minutes: isToday ? input.minutesToday : 0,
      lessons: 0, reviews: 0,
      intensity: active.has(date) ? 2 : 0,
    };
  });
  return {
    source: 'local', rangeDays: days,
    totals: {
      xp: input.xp, minutes: input.minutesToday, lessons: 0, reviews: 0,
      activeDays: heatmap.filter((d) => d.intensity > 0).length,
      lessonsCompleted: input.completedLessons, examsCompleted: 0,
    },
    skillTrends: Object.entries(input.skillProgress).map(([skill, mastery]) => ({
      skill, mastery, xp: 0, points: [],
    })),
    activityHeatmap: heatmap,
    wordsLearned: { total: 0, savedWords: 0, flashcards: 0, byDay: [] },
    history: [],
  };
}

export const analyticsApi = {
  progress: (days = 30): Promise<ApiResult<ProgressAnalytics | null>> => {
    const today = new Date().toISOString().slice(0, 10);
    return tryApi(async () => normalizeAnalytics(
      await api.get<unknown>(`/analytics/progress?today=${today}&days=${days}`)));
  },
};
