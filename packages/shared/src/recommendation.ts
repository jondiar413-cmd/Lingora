import { cefrIndex, type CefrLevel } from './cefr.js';

// Next-lesson recommendation: pure ranking over the lesson catalogue, shared
// by the API (home/dashboard payload) and the mobile app (offline fallback).
export interface LessonCandidate {
  id: string;
  level: CefrLevel;
  /** Position within its level/course; lower comes first. */
  order: number;
  skill?: string;
  /** Lessons that must be completed before this one unlocks. */
  prerequisiteIds?: readonly string[];
}

export interface NextLessonInput {
  currentLevel: CefrLevel;
  completedLessonIds: Iterable<string>;
  lessons: readonly LessonCandidate[];
  /** Skills the learner is weak in (e.g. from scoreQuiz); boosted in ranking. */
  weakSkills?: readonly string[];
}

/**
 * Rank the lessons a learner should do next, best first.
 *
 * Eligible lessons are uncompleted, have all prerequisites completed, and sit
 * at most one CEFR level above the learner (so finishing a level naturally
 * promotes into the next). Ranking buckets, in order:
 *   1. current level, 2. lower levels (gap-filling), 3. one level up.
 * Within a bucket, weak-skill lessons come first, then catalogue order,
 * then id — so the result is fully deterministic for a given input.
 */
export function recommendNextLessons(
  input: NextLessonInput,
  limit = 5,
): LessonCandidate[] {
  const completed = new Set(input.completedLessonIds);
  const weak = new Set(input.weakSkills ?? []);
  const current = cefrIndex(input.currentLevel);

  const bucket = (lesson: LessonCandidate): number => {
    const level = cefrIndex(lesson.level);
    return level === current ? 0 : level < current ? 1 : 2;
  };

  return input.lessons
    .filter((lesson) => {
      if (completed.has(lesson.id)) return false;
      if (cefrIndex(lesson.level) > current + 1) return false;
      return (lesson.prerequisiteIds ?? []).every((id) => completed.has(id));
    })
    .sort((a, b) => {
      const byBucket = bucket(a) - bucket(b);
      if (byBucket !== 0) return byBucket;
      const byWeakSkill =
        Number(b.skill != null && weak.has(b.skill)) -
        Number(a.skill != null && weak.has(a.skill));
      if (byWeakSkill !== 0) return byWeakSkill;
      if (a.order !== b.order) return a.order - b.order;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    })
    .slice(0, Math.max(0, limit));
}

/** The single best next lesson, or null when nothing is eligible. */
export function recommendNextLesson(input: NextLessonInput): LessonCandidate | null {
  return recommendNextLessons(input, 1)[0] ?? null;
}
