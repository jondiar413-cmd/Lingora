import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * Dashboard progress analytics, derived only from rows that already exist
 * in the schema (DailyActivity, SkillProgress, Attempt, ExamAttempt,
 * SavedWord, Flashcard, LessonProgress). No new tables, no invented data:
 * a learner with no activity gets explicit zeroes / empty series, and the
 * client labels that as an empty state rather than a chart of fake points.
 *
 * GET /analytics/progress?today=YYYY-MM-DD&days=7..180 (default 30)
 * `today` is the client-local date so the heatmap follows the learner's
 * timezone, matching modules/progress.
 */
export const analyticsQuerySchema = z.object({
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  days: z.coerce.number().int().min(7).max(180).default(30),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

const DAY_MS = 86_400_000;
const SKILLS = [
  'grammar', 'vocabulary', 'listening', 'reading', 'speaking', 'writing', 'pronunciation',
] as const;

export function addDays(dateStr: string, days: number): string {
  return new Date(new Date(`${dateStr}T00:00:00.000Z`).getTime() + days * DAY_MS)
    .toISOString().slice(0, 10);
}
export function dateRange(today: string, days: number): string[] {
  return Array.from({ length: days }, (_, i) => addDays(today, i - (days - 1)));
}
/** 0 = no activity … 4 = busiest day in range (relative, documented to client). */
export function heatIntensity(value: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (value <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((value / max) * 4))) as 1 | 2 | 3 | 4;
}

interface ActivityRow {
  date: Date; xpEarned: number; minutesStudied: number;
  lessonsDone: number; reviewsDone: number;
}

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async progress(userId: string, query: AnalyticsQuery) {
    const { today, days } = query;
    const dates = dateRange(today, days);
    const from = new Date(`${dates[0]}T00:00:00.000Z`);
    const toExclusive = new Date(`${addDays(today, 1)}T00:00:00.000Z`);

    const [
      activity, skills, attempts, examAttempts, savedWords, flashcards,
      savedWordTotal, flashcardTotal, lessonsCompleted, examsCompleted,
    ] = await Promise.all([
      this.prisma.dailyActivity.findMany({
        where: { userId, date: { gte: from, lt: toExclusive } },
        orderBy: { date: 'asc' },
      }) as Promise<ActivityRow[]>,
      this.prisma.skillProgress.findMany({ where: { userId } }),
      this.prisma.attempt.findMany({
        where: { userId, createdAt: { gte: from, lt: toExclusive } },
        orderBy: { createdAt: 'asc' }, take: 1000,
        include: { exercise: { select: { skill: true } } },
      }),
      this.prisma.examAttempt.findMany({
        where: { userId, submittedAt: { gte: from, lt: toExclusive } },
        orderBy: { submittedAt: 'desc' }, take: 50,
        include: { exam: { select: { title: true, skill: true } } },
      }),
      this.prisma.savedWord.findMany({
        where: { userId, createdAt: { gte: from, lt: toExclusive } },
        orderBy: { createdAt: 'asc' }, select: { createdAt: true },
      }),
      this.prisma.flashcard.findMany({
        where: { userId, deletedAt: null, createdAt: { gte: from, lt: toExclusive } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true, repetitions: true, intervalDays: true },
      }),
      this.prisma.savedWord.count({ where: { userId } }),
      this.prisma.flashcard.count({ where: { userId, deletedAt: null } }),
      this.prisma.lessonProgress.count({ where: { userId, status: 'completed' } }),
      this.prisma.examAttempt.count({ where: { userId, submittedAt: { not: null } } }),
    ]);

    // --- activity heatmap + totals (zero-filled for every day in range) ---
    const activityRows = activity as ActivityRow[];
    const byDate = new Map<string, ActivityRow>(
      activityRows.map((a) => [a.date.toISOString().slice(0, 10), a]));
    const maxXp = Math.max(0, ...activityRows.map((a) => a.xpEarned));
    const activityHeatmap = dates.map((date) => {
      const row = byDate.get(date);
      const xp = row?.xpEarned ?? 0;
      return {
        date, xp,
        minutes: row?.minutesStudied ?? 0,
        lessons: row?.lessonsDone ?? 0,
        reviews: row?.reviewsDone ?? 0,
        intensity: heatIntensity(xp, maxXp),
      };
    });
    const totals = {
      xp: activityHeatmap.reduce((s, d) => s + d.xp, 0),
      minutes: activityHeatmap.reduce((s, d) => s + d.minutes, 0),
      lessons: activityHeatmap.reduce((s, d) => s + d.lessons, 0),
      reviews: activityHeatmap.reduce((s, d) => s + d.reviews, 0),
      activeDays: activityHeatmap.filter((d) => d.xp > 0 || d.minutes > 0).length,
      lessonsCompleted, examsCompleted,
    };

    // --- skill trends: current mastery snapshot + per-day attempt scores ---
    // Attempt rows carry a skill only via their exercise; attempts without
    // an exercise still count in history but cannot be attributed to a skill.
    const skillRows = skills as Array<{
      skill: string; xp: number; mastery: number; level: string; updatedAt: Date;
    }>;
    const skillTrends = SKILLS.map((skill) => {
      const row = skillRows.find((s) => s.skill === skill);
      const perDay = new Map<string, { sum: number; count: number }>();
      for (const a of attempts as Array<{
        createdAt: Date; scorePercent: number; exercise: { skill: string } | null;
      }>) {
        if (a.exercise?.skill !== skill) continue;
        const date = a.createdAt.toISOString().slice(0, 10);
        const cur = perDay.get(date) ?? { sum: 0, count: 0 };
        cur.sum += a.scorePercent; cur.count += 1;
        perDay.set(date, cur);
      }
      return {
        skill,
        mastery: row ? Math.max(0, Math.min(1, row.mastery)) : null,
        xp: row?.xp ?? 0,
        level: row?.level ?? null,
        points: [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(
          ([date, v]) => ({
            date, scorePercent: Math.round(v.sum / v.count), attempts: v.count,
          }),
        ),
      };
    }).filter((s) => s.mastery !== null || s.points.length > 0);

    // --- words learned: saved words + own flashcards, cumulative by day ---
    const learnedByDay = new Map<string, number>();
    for (const w of savedWords as Array<{ createdAt: Date }>) {
      const d = w.createdAt.toISOString().slice(0, 10);
      learnedByDay.set(d, (learnedByDay.get(d) ?? 0) + 1);
    }
    for (const f of flashcards as Array<{ createdAt: Date }>) {
      const d = f.createdAt.toISOString().slice(0, 10);
      learnedByDay.set(d, (learnedByDay.get(d) ?? 0) + 1);
    }
    let cumulative = Math.max(
      0, savedWordTotal + flashcardTotal
        - [...learnedByDay.values()].reduce((s, n) => s + n, 0),
    );
    const wordsByDay = dates.map((date) => {
      const count = learnedByDay.get(date) ?? 0;
      cumulative += count;
      return { date, count, cumulative };
    });
    const matureCards = (flashcards as Array<{ intervalDays: number }>)
      .filter((f) => f.intervalDays >= 21).length;

    // --- recent history (newest first, mixed kinds) ---
    type HistoryItem = {
      id: string; kind: 'attempt' | 'exam'; date: string;
      title: string | null; skill: string | null; scorePercent: number | null;
    };
    const history: HistoryItem[] = [
      ...(attempts as Array<{
        id: string; createdAt: Date; scorePercent: number;
        exercise: { skill: string } | null;
      }>).map((a): HistoryItem => ({
        id: a.id, kind: 'attempt', date: a.createdAt.toISOString(),
        title: null, skill: a.exercise?.skill ?? null, scorePercent: a.scorePercent,
      })),
      ...(examAttempts as Array<{
        id: string; submittedAt: Date | null; scorePercent: number | null;
        exam: { title: string; skill: string | null } | null;
      }>).filter((e) => e.submittedAt).map((e): HistoryItem => ({
        id: e.id, kind: 'exam', date: (e.submittedAt as Date).toISOString(),
        title: e.exam?.title ?? null, skill: e.exam?.skill ?? null,
        scorePercent: e.scorePercent,
      })),
    ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 50);

    return {
      range: { from: dates[0], to: today, days },
      totals,
      skillTrends,
      activityHeatmap,
      wordsLearned: {
        total: savedWordTotal + flashcardTotal,
        savedWords: savedWordTotal,
        flashcards: flashcardTotal,
        matureFlashcardsInRange: matureCards,
        byDay: wordsByDay,
      },
      history,
    };
  }
}
