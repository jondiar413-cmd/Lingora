/** Pure next-lesson recommendation (unit-tested without DB). */

export const LEVEL_ORDER = ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;

export interface RecommendableLesson {
  id: string;
  title: string;
  level: string;
  skill: string | null;
  type: string;
  sortOrder: number;
  courseSortOrder: number;
  chapterSortOrder: number;
}

export interface RecommendationInput {
  lessons: RecommendableLesson[]; // published only
  completedLessonIds: ReadonlySet<string>;
  currentLevel: string;
  /** skill -> mastery 0..1 (missing = unknown, treated as 0.5) */
  skillMastery: Record<string, number>;
  /** skills the learner recently got wrong, most frequent first */
  weakSkills: string[];
}

export interface Recommendation {
  lesson: RecommendableLesson | null;
  reason: string;
  weakSkills: string[];
}

function levelDistance(a: string, b: string): number {
  const ia = LEVEL_ORDER.indexOf(a as (typeof LEVEL_ORDER)[number]);
  const ib = LEVEL_ORDER.indexOf(b as (typeof LEVEL_ORDER)[number]);
  if (ia < 0 || ib < 0) return 99;
  return ib - ia; // negative = below current level (review), positive = stretch
}

/**
 * Scoring (lower is better), deterministic:
 * 1. Prefer lessons at the learner's current level, then one level up,
 *    then review below; far-above levels are effectively excluded by cost.
 * 2. Within that, prefer the weakest skill (recent weak skills first,
 *    then lowest mastery).
 * 3. Tie-break by curriculum order (course, chapter, lesson sortOrder).
 */
export function recommendNextLesson(input: RecommendationInput): Recommendation {
  const remaining = input.lessons.filter((l) => !input.completedLessonIds.has(l.id));
  if (!remaining.length) {
    return {
      lesson: null,
      reason: input.lessons.length
        ? 'All published lessons are complete'
        : 'No published lessons yet',
      weakSkills: input.weakSkills,
    };
  }
  const weakRank = new Map(input.weakSkills.map((s, i) => [s, i]));
  const scored = remaining.map((lesson) => {
    const dist = levelDistance(input.currentLevel, lesson.level);
    const levelCost = dist === 0 ? 0 : dist === 1 ? 10 : dist < 0 ? 20 + Math.abs(dist) : 50 + dist;
    const skill = lesson.skill ?? lesson.type;
    const weakCost = weakRank.has(skill) ? (weakRank.get(skill) as number) : 10;
    const mastery = input.skillMastery[skill] ?? 0.5;
    const score = levelCost * 100 + weakCost * 5 + mastery * 4;
    return { lesson, score, dist, skill };
  });
  scored.sort((a, b) =>
    a.score - b.score
    || a.lesson.courseSortOrder - b.lesson.courseSortOrder
    || a.lesson.chapterSortOrder - b.lesson.chapterSortOrder
    || a.lesson.sortOrder - b.lesson.sortOrder
    || a.lesson.id.localeCompare(b.lesson.id));
  const best = scored[0];
  const reason = best.dist === 1
    ? `Next level (${best.lesson.level}) ${best.skill} lesson — current level is complete or nearly so`
    : weakRank.has(best.skill)
      ? `Targets your weak skill: ${best.skill}`
      : `Next ${best.lesson.level} lesson in curriculum order (${best.skill})`;
  return { lesson: best.lesson, reason, weakSkills: input.weakSkills };
}

/** Aggregate weakSkills JSON arrays from recent attempts, most frequent first. */
export function aggregateWeakSkills(attemptWeakSkills: unknown[]): string[] {
  const counts = new Map<string, number>();
  for (const entry of attemptWeakSkills) {
    if (!Array.isArray(entry)) continue;
    for (const skill of entry) {
      if (typeof skill === 'string') counts.set(skill, (counts.get(skill) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([skill]) => skill);
}

export interface ProgressSummary {
  totalPublished: number;
  completed: number;
  percentComplete: number;
  xpEarned: number;
  byLevel: Record<string, { total: number; completed: number }>;
  bySkill: Record<string, { total: number; completed: number }>;
}

export function summarizeProgress(
  lessons: { id: string; level: string; skill: string | null; type: string }[],
  completed: { lessonId: string; xpEarned: number }[],
): ProgressSummary {
  const completedIds = new Set(completed.map((c) => c.lessonId));
  const byLevel: ProgressSummary['byLevel'] = {};
  const bySkill: ProgressSummary['bySkill'] = {};
  for (const lesson of lessons) {
    const skill = lesson.skill ?? lesson.type;
    byLevel[lesson.level] ??= { total: 0, completed: 0 };
    bySkill[skill] ??= { total: 0, completed: 0 };
    byLevel[lesson.level].total += 1;
    bySkill[skill].total += 1;
    if (completedIds.has(lesson.id)) {
      byLevel[lesson.level].completed += 1;
      bySkill[skill].completed += 1;
    }
  }
  const completedCount = lessons.filter((l) => completedIds.has(l.id)).length;
  return {
    totalPublished: lessons.length,
    completed: completedCount,
    percentComplete: lessons.length ? Math.round((completedCount / lessons.length) * 100) : 0,
    xpEarned: completed.reduce((sum, c) => sum + c.xpEarned, 0),
    byLevel,
    bySkill,
  };
}
