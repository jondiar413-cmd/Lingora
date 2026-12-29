import {
  aggregateWeakSkills, recommendNextLesson, summarizeProgress,
  type RecommendableLesson,
} from './recommendation';

function lesson(partial: Partial<RecommendableLesson> & { id: string }): RecommendableLesson {
  return {
    title: partial.id, level: 'A1', skill: 'grammar', type: 'grammar',
    sortOrder: 0, courseSortOrder: 0, chapterSortOrder: 0, ...partial,
  };
}

describe('recommendNextLesson', () => {
  const lessons = [
    lesson({ id: 'a1-grammar', skill: 'grammar', sortOrder: 0 }),
    lesson({ id: 'a1-listening', skill: 'listening', type: 'listening', sortOrder: 1 }),
    lesson({ id: 'a2-grammar', level: 'A2', skill: 'grammar', sortOrder: 0, courseSortOrder: 1 }),
    lesson({ id: 'b1-grammar', level: 'B1', skill: 'grammar', sortOrder: 0, courseSortOrder: 2 }),
  ];

  it('prefers current level and curriculum order by default', () => {
    const r = recommendNextLesson({
      lessons, completedLessonIds: new Set(), currentLevel: 'A1',
      skillMastery: {}, weakSkills: [],
    });
    expect(r.lesson?.id).toBe('a1-grammar');
  });

  it('targets a recent weak skill within the current level', () => {
    const r = recommendNextLesson({
      lessons, completedLessonIds: new Set(), currentLevel: 'A1',
      skillMastery: { grammar: 0.9, listening: 0.2 }, weakSkills: ['listening'],
    });
    expect(r.lesson?.id).toBe('a1-listening');
    expect(r.reason).toContain('listening');
  });

  it('skips completed lessons and moves up a level when current is done', () => {
    const r = recommendNextLesson({
      lessons, completedLessonIds: new Set(['a1-grammar', 'a1-listening']),
      currentLevel: 'A1', skillMastery: {}, weakSkills: [],
    });
    expect(r.lesson?.id).toBe('a2-grammar');
  });

  it('returns null with a reason when everything is complete / empty', () => {
    const done = recommendNextLesson({
      lessons, completedLessonIds: new Set(lessons.map((l) => l.id)),
      currentLevel: 'A1', skillMastery: {}, weakSkills: [],
    });
    expect(done.lesson).toBeNull();
    expect(done.reason).toContain('complete');
    const empty = recommendNextLesson({
      lessons: [], completedLessonIds: new Set(), currentLevel: 'A1',
      skillMastery: {}, weakSkills: [],
    });
    expect(empty.lesson).toBeNull();
  });
});

describe('aggregateWeakSkills / summarizeProgress', () => {
  it('counts weak skills most-frequent first, ignoring junk', () => {
    expect(aggregateWeakSkills([['grammar', 'listening'], ['grammar'], 'nope', [42]]))
      .toEqual(['grammar', 'listening']);
  });

  it('summarizes completion by level and skill', () => {
    const summary = summarizeProgress(
      [
        { id: '1', level: 'A1', skill: 'grammar', type: 'grammar' },
        { id: '2', level: 'A1', skill: 'reading', type: 'reading' },
        { id: '3', level: 'A2', skill: null, type: 'listening' },
      ],
      [{ lessonId: '1', xpEarned: 20 }, { lessonId: '3', xpEarned: 25 }],
    );
    expect(summary).toMatchObject({ totalPublished: 3, completed: 2, percentComplete: 67, xpEarned: 45 });
    expect(summary.byLevel.A1).toEqual({ total: 2, completed: 1 });
    expect(summary.bySkill.listening).toEqual({ total: 1, completed: 1 });
  });
});
