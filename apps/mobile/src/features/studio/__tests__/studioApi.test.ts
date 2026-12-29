jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn(() => () => undefined) },
}));
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => { throw new Error('no sqlite in tests'); }),
}));

import {
  analyzeTextLocally, buildLocalReviewPlan, nextDueAt, normalizeDecks,
  normalizeNotes, normalizeQuizzes, normalizeReviewPlan, normalizeSaved,
  normalizeTextAnalysis, scoreQuizLocally, validateQuizDraft,
  type StudioDeck,
} from '../studioApi';

describe('studio normalizers (defensive vs sibling API shapes)', () => {
  it('normalizes notes from wrapped and aliased payloads, drops junk', () => {
    const notes = normalizeNotes({
      data: [
        { id: 'n1', title: 'Past tense', content: 'went', tags: ['grammar'], isPinned: true },
        { title: 'no id' },
        'junk',
      ],
    });
    expect(notes).toEqual([expect.objectContaining({
      id: 'n1', body: 'went', pinned: true, source: 'server',
    })]);
    expect(normalizeNotes(null)).toEqual([]);
  });

  it('normalizes decks/cards with term/definition aliases', () => {
    const decks = normalizeDecks({
      decks: [{
        id: 'd1', name: 'Travel',
        cards: [{ id: 'c1', term: 'ticket', definition: 'بلیط' }, { id: 'bad' }],
      }],
    });
    expect(decks[0]).toMatchObject({ title: 'Travel', cardCount: 1 });
    expect(decks[0]?.cards[0]).toMatchObject({ front: 'ticket', back: 'بلیط' });
  });

  it('normalizes quizzes with string options and correctIndex', () => {
    const quizzes = normalizeQuizzes([{
      id: 'q1', title: 'Basics',
      questions: [{
        id: 'qq1', question: 'She ___ a teacher.', options: ['am', 'is'], correctIndex: 1,
      }, { prompt: 'no options', options: [] }],
    }]);
    expect(quizzes[0]?.questions).toHaveLength(1);
    expect(quizzes[0]?.questions[0]?.correctOptionId).toBe('opt-1');
  });

  it('normalizes saved + review plan, sorted by due date', () => {
    expect(normalizeSaved({ items: [{ id: 's1', type: 'word', headword: 'apple' }] })[0])
      .toMatchObject({ kind: 'word', title: 'apple' });
    const plan = normalizeReviewPlan({
      items: [
        { id: 'p2', title: 'Later', dueAt: '2026-02-01T00:00:00Z' },
        { id: 'p1', title: 'Sooner', due: '2026-01-01T00:00:00Z', minutes: 5 },
        { title: 'no date' },
      ],
    });
    expect(plan.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(plan[0]?.estimatedMinutes).toBe(5);
  });

  it('normalizes real sibling shapes: deck _count, quiz isCorrect, plan buckets', () => {
    const decks = normalizeDecks({ data: [{ id: 'd1', name: 'Travel', _count: { cards: 7 } }] });
    expect(decks[0]).toMatchObject({ title: 'Travel', cardCount: 7 });
    const quizzes = normalizeQuizzes({ data: [{
      id: 'q1', title: 'T',
      questions: [{ id: 'qq', prompt: 'p', options: [
        { id: 'o0', text: 'a', isCorrect: false },
        { id: 'o1', text: 'b', isCorrect: true },
      ] }],
    }] });
    expect(quizzes[0]?.questions[0]?.correctOptionId).toBe('o1');
    const plan = normalizeReviewPlan({ data: {
      startDate: '2026-01-05', overdue: 3, dueToday: 2,
      buckets: [{ date: '2026-01-05', dueCount: 2 }, { date: '2026-01-06', dueCount: 0 }],
    } });
    expect(plan.map((i) => i.count)).toEqual([3, 2]);
    expect(normalizeTextAnalysis({ data: {
      status: 'ai_not_configured', feedback: null, aiConfigured: false,
    } })).toBeNull();
    expect(normalizeTextAnalysis({ data: {
      status: 'completed', aiConfigured: true,
      feedback: { summary: 'Good', correctedText: 'Fixed.', vocabulary: [
        { word: 'went', meaning: 'رفت', example: 'I went.' }], nextSteps: ['Practice'] },
    } })).toMatchObject({ source: 'server', correctedText: 'Fixed.' });
  });

  it('text analysis: server shape passes, empty shape is null (no fake)', () => {
    expect(normalizeTextAnalysis({ data: { wordCount: 42, level: 'A2', suggestions: ['x'] } }))
      .toMatchObject({ source: 'server', wordCount: 42, levelEstimate: 'A2' });
    expect(normalizeTextAnalysis({ data: {} })).toBeNull();
    expect(normalizeTextAnalysis(null)).toBeNull();
  });
});

describe('studio pure helpers', () => {
  it('scores a local quiz only when the answer key exists', () => {
    const questions = [{
      id: 'q1', prompt: 'p', correctOptionId: 'opt-1',
      options: [{ id: 'opt-0', text: 'a' }, { id: 'opt-1', text: 'b' }],
    }];
    expect(scoreQuizLocally(questions, { q1: 'opt-1' }))
      .toMatchObject({ correct: 1, total: 1, percent: 100, source: 'local' });
    expect(scoreQuizLocally(
      [{ id: 'q1', prompt: 'p', options: questions[0]!.options }], { q1: 'opt-1' },
    )).toBeNull();
  });

  it('validates quiz drafts', () => {
    expect(validateQuizDraft('', [])).toBe('title');
    expect(validateQuizDraft('T', [])).toBe('questions');
    expect(validateQuizDraft('T', [{
      id: 'q', prompt: 'p', correctOptionId: 'a',
      options: [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }],
    }])).toBeNull();
  });

  it('local text analysis counts real stats and invents no level', () => {
    const r = analyzeTextLocally('The extraordinary elephant walked slowly. It was happy!');
    expect(r.source).toBe('local');
    expect(r.wordCount).toBe(8);
    expect(r.sentenceCount).toBe(2);
    expect(r.levelEstimate).toBeUndefined();
    expect(r.suggestions).toEqual([]);
    expect(r.longWords).toContain('extraordinary');
  });

  it('builds a local review plan from due cards and schedules grades', () => {
    const now = new Date('2026-01-10T12:00:00Z');
    const decks: StudioDeck[] = [{
      id: 'd1', title: 'Travel', cardCount: 2, source: 'local',
      cards: [
        { id: 'c1', front: 'a', back: 'b', dueAt: '2026-01-09T00:00:00Z', source: 'local' },
        { id: 'c2', front: 'c', back: 'd', dueAt: '2026-01-20T00:00:00Z', source: 'local' },
      ],
    }];
    const plan = buildLocalReviewPlan(decks, now);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ title: 'Travel', deckId: 'd1' });
    expect(new Date(nextDueAt('easy', now)) > new Date(nextDueAt('good', now))).toBe(true);
    expect(new Date(nextDueAt('again', now)).getTime() - now.getTime()).toBe(10 * 60_000);
  });
});
