/**
 * Starter seed content invariants (starter-v2): one authored starter
 * course per CEFR level A0–C2, every skill covered per course, exactly one
 * correct option per question, dictionary entries for every level.
 * Content is labelled starter — this guards shape, not curriculum depth.
 */
// Loaded via require with local types: prisma/seed-data.ts lives outside
// the API tsconfig rootDir (src/), so a static import breaks typecheck
// (TS6059) even though ts-jest resolves it fine.
interface SeedLessonShape {
  slug: string; skill: string; blocks: unknown[];
  exercise: { questions: { options: { isCorrect: boolean }[]; explanation: string }[] };
}
interface SeedCourseShape {
  slug: string; title: string; description: string; level: string;
  chapters: { lessons: SeedLessonShape[] }[];
}
interface SeedVocabularyShape {
  headword: string; partOfSpeech: string; level: string;
  faTranslation: string; exampleEn: string; exampleFa: string;
}
// eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports
const { STARTER_COURSES, STARTER_SEED_VERSION, STARTER_VOCABULARY } = require(
  '../../../prisma/seed-data',
) as {
  STARTER_COURSES: SeedCourseShape[];
  STARTER_SEED_VERSION: string;
  STARTER_VOCABULARY: SeedVocabularyShape[];
};

describe('starter seed data (starter-v2)', () => {
  it('is versioned and covers A0–C2 in order, labelled starter', () => {
    expect(STARTER_SEED_VERSION).toBe('starter-v2');
    expect(STARTER_COURSES.map((c) => c.level))
      .toEqual(['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']);
    for (const course of STARTER_COURSES) {
      expect(course.title).toContain('(Starter)');
      expect(course.description.toLowerCase()).toContain('starter');
    }
  });

  it('each course has six lessons covering all six skills, unique slugs', () => {
    const slugs = new Set<string>();
    for (const course of STARTER_COURSES) {
      expect(slugs.has(course.slug)).toBe(false);
      slugs.add(course.slug);
      const lessons = course.chapters.flatMap((ch) => ch.lessons);
      expect(lessons).toHaveLength(6);
      expect(lessons.map((l) => l.skill).sort()).toEqual(
        ['grammar', 'listening', 'reading', 'speaking', 'vocabulary', 'writing'],
      );
      for (const lesson of lessons) {
        expect(slugs.has(lesson.slug)).toBe(false);
        slugs.add(lesson.slug);
        expect(lesson.blocks.length).toBeGreaterThan(0);
        for (const q of lesson.exercise.questions) {
          expect(q.options).toHaveLength(4);
          expect(q.options.filter((o) => o.isCorrect)).toHaveLength(1);
          expect(q.explanation.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('dictionary starter entries exist for every level incl. B2/C1/C2', () => {
    const byLevel = new Map<string, number>();
    const keys = new Set<string>();
    for (const entry of STARTER_VOCABULARY) {
      byLevel.set(entry.level, (byLevel.get(entry.level) ?? 0) + 1);
      const key = `${entry.headword}|${entry.partOfSpeech}`;
      expect(keys.has(key)).toBe(false);
      keys.add(key);
      expect(entry.faTranslation.length).toBeGreaterThan(0);
      expect(entry.exampleEn.length).toBeGreaterThan(0);
      expect(entry.exampleFa.length).toBeGreaterThan(0);
    }
    for (const level of ['A0', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']) {
      expect(byLevel.get(level) ?? 0).toBeGreaterThanOrEqual(8);
    }
  });
});
