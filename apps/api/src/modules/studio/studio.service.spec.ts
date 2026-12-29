/**
 * PrismaService + AiGatewayService are mocked so the suite runs without a
 * generated Prisma client, a database, or live AI credentials.
 * @lingora/shared is used for real (built dist) for scoreQuiz/feedback modes.
 */
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
jest.mock('../ai-gateway/ai-gateway.service', () => ({
  AiGatewayService: class AiGatewayService {},
}));

import { HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  createCustomQuizSchema, createNoteSchema, createSavedContentSchema,
  StudioService,
} from './studio.service';

const quizRow = {
  id: 'quiz-1', userId: 'user-1', title: 'My quiz', description: '',
  questions: [
    {
      id: 'q1', prompt: 'She ___ happy.', explanation: 'She is.',
      skill: 'grammar', level: 'A1', sortOrder: 0,
      options: [
        { id: 'o0', text: 'is', isCorrect: true },
        { id: 'o1', text: 'are', isCorrect: false },
      ],
    },
    {
      id: 'q2', prompt: 'Pick a colour.', explanation: 'Blue.',
      skill: 'vocabulary', level: 'A0', sortOrder: 1,
      options: [
        { id: 'o0', text: 'table', isCorrect: false },
        { id: 'o1', text: 'blue', isCorrect: true },
      ],
    },
  ],
};

function make() {
  const prisma = {
    personalNote: {
      create: jest.fn(async ({ data }: never) => ({ id: 'note-1', ...(data as object) })),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({ id: 'note-1', userId: 'user-1', title: 'T' }),
      update: jest.fn(async ({ data }: never) => ({ id: 'note-1', ...(data as object) })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    flashcardDeck: {
      create: jest.fn(async ({ data }: never) => ({ id: 'deck-1', ...(data as object) })),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({ id: 'deck-1', userId: 'user-1', name: 'D' }),
      update: jest.fn(async ({ data }: never) => ({ id: 'deck-1', ...(data as object) })),
    },
    flashcard: {
      create: jest.fn(async ({ data }: never) => ({ id: 'card-1', ...(data as object) })),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({ id: 'card-1', userId: 'user-1' }),
      update: jest.fn(async ({ data }: never) => ({ id: 'card-1', ...(data as object) })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    customQuiz: {
      create: jest.fn(async ({ data }: never) => ({ id: 'quiz-1', ...(data as object) })),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(quizRow),
      update: jest.fn().mockResolvedValue(quizRow),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    customQuizQuestion: {
      create: jest.fn(async ({ data }: never) => ({ id: 'q-new', ...(data as object) })),
      deleteMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
    customQuizAttempt: {
      create: jest.fn(async ({ data }: never) => ({ id: 'attempt-1', ...(data as object) })),
      findMany: jest.fn().mockResolvedValue([]),
    },
    savedContent: {
      upsert: jest.fn(async ({ create }: never) => ({ id: 'saved-1', ...(create as object) })),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({ id: 'saved-1', userId: 'user-1' }),
      update: jest.fn(async ({ data }: never) => ({ id: 'saved-1', ...(data as object) })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    textAnalysis: {
      create: jest.fn(async ({ data }: never) => ({
        id: 'analysis-1', feedback: null, ...(data as object),
      })),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue({
        id: 'analysis-1', userId: 'user-1', text: 'I goes to school.',
        mode: 'writing-analysis', level: 'A2', status: 'ai_not_configured', feedback: null,
      }),
      update: jest.fn(async ({ data }: never) => ({
        id: 'analysis-1', text: 'I goes to school.', mode: 'writing-analysis',
        level: 'A2', ...(data as object),
      })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: jest.fn(async (ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const ai = { feedback: jest.fn() };
  return {
    prisma, ai,
    service: new StudioService(prisma as never, ai as never),
  };
}

describe('StudioService notes', () => {
  it('creates, updates and soft-deletes owner-scoped notes', async () => {
    const { prisma, service } = make();
    await service.createNote('user-1', { title: 'T', body: 'B', tags: ['grammar'], pinned: true });
    expect(prisma.personalNote.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', title: 'T', body: 'B', tags: ['grammar'], pinned: true },
    });
    await service.updateNote('user-1', 'note-1', { pinned: false });
    expect(prisma.personalNote.findFirst).toHaveBeenCalledWith({
      where: { id: 'note-1', userId: 'user-1', deletedAt: null },
    });
    await expect(service.deleteNote('user-1', 'note-1')).resolves.toEqual({ deleted: true });
    prisma.personalNote.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.deleteNote('user-1', 'missing')).rejects.toThrow('Note not found');
  });

  it('rejects empty notes at the schema boundary', () => {
    expect(createNoteSchema.safeParse({ title: '', body: '  ' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ body: 'hello' }).success).toBe(true);
  });
});

describe('StudioService decks + flashcards', () => {
  it('deleting a deck unfiles its cards instead of deleting them', async () => {
    const { prisma, service } = make();
    const result = await service.deleteDeck('user-1', 'deck-1');
    expect(result.deleted).toBe(true);
    expect(prisma.flashcard.updateMany).toHaveBeenCalledWith({
      where: { deckId: 'deck-1', userId: 'user-1' }, data: { deckId: null },
    });
  });

  it('creating a card in a deck verifies deck ownership first', async () => {
    const { prisma, service } = make();
    await service.createFlashcard('user-1', { front: 'f', back: 'b', deckId: 'deck-1' });
    expect(prisma.flashcardDeck.findFirst).toHaveBeenCalled();
    expect(prisma.flashcard.create).toHaveBeenCalledWith({
      data: { userId: 'user-1', front: 'f', back: 'b', deckId: 'deck-1' },
    });
    prisma.flashcardDeck.findFirst.mockResolvedValue(null);
    await expect(service.createFlashcard('user-1', { front: 'f', back: 'b', deckId: 'other' }))
      .rejects.toThrow('Deck not found');
  });
});

describe('StudioService custom quizzes', () => {
  it('schema requires exactly one correct option per question', () => {
    const base = { title: 'Q', questions: [{ prompt: 'p', options: [{ text: 'a' }, { text: 'b' }] }] };
    expect(createCustomQuizSchema.safeParse(base).success).toBe(false);
    const ok = {
      title: 'Q',
      questions: [{ prompt: 'p', options: [{ text: 'a', isCorrect: true }, { text: 'b' }] }],
    };
    expect(createCustomQuizSchema.safeParse(ok).success).toBe(true);
  });

  it('take view strips correct flags and explanations', async () => {
    const { service } = make();
    const take = await service.takeQuiz('user-1', 'quiz-1');
    expect(take.questions).toHaveLength(2);
    for (const q of take.questions) {
      expect(q).not.toHaveProperty('explanation');
      for (const o of q.options) expect(Object.keys(o).sort()).toEqual(['id', 'text']);
    }
  });

  it('attempt scores server-side, unanswered counts wrong, review revealed after', async () => {
    const { prisma, service } = make();
    const result = await service.attemptQuiz('user-1', 'quiz-1', {
      answers: [{ questionId: 'q1', selectedOptionId: 'o0' }], // q2 unanswered
    });
    expect(result.correct).toBe(1);
    expect(result.total).toBe(2);
    expect(result.scorePercent).toBe(50);
    expect(result.weakSkills).toContain('vocabulary');
    expect(result.review[1]?.correctOptionId).toBe('o1');
    expect(prisma.customQuizAttempt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ userId: 'user-1', quizId: 'quiz-1', scorePercent: 50 }),
    });
    await expect(service.attemptQuiz('user-1', 'quiz-1', {
      answers: [{ questionId: 'nope', selectedOptionId: null }],
    })).rejects.toThrow('Unknown question');
  });
});

describe('StudioService saved library', () => {
  it('upserts by kind+refId and requires a url for external items', async () => {
    const { prisma, service } = make();
    await service.saveContent('user-1', {
      kind: 'lesson', refId: 'lesson-1', title: 'L', note: '', tags: [],
    });
    const call = prisma.savedContent.upsert.mock.calls[0][0] as {
      where: unknown; update: { deletedAt: unknown };
    };
    expect(call.where).toEqual({
      userId_kind_refId: { userId: 'user-1', kind: 'lesson', refId: 'lesson-1' },
    });
    expect(call.update.deletedAt).toBeNull(); // re-save revives
    expect(createSavedContentSchema.safeParse({ kind: 'external', refId: 'x' }).success)
      .toBe(false);
    expect(createSavedContentSchema.safeParse({
      kind: 'external', refId: 'https://example.com/a', url: 'https://example.com/a',
    }).success).toBe(true);
  });
});

describe('StudioService review plan', () => {
  it('buckets overdue/today/upcoming, maturity and due-by-deck', async () => {
    const { prisma, service } = make();
    const day = 86_400_000;
    const start = new Date('2026-01-05T00:00:00.000Z');
    prisma.flashcard.findMany.mockResolvedValue([
      { dueAt: new Date(start.getTime() - day), repetitions: 2, intervalDays: 6, deckId: 'deck-1' },
      { dueAt: new Date(start.getTime() + 3600_000), repetitions: 0, intervalDays: 0, deckId: null },
      { dueAt: new Date(start.getTime() + 2 * day), repetitions: 5, intervalDays: 30, deckId: 'deck-1' },
      { dueAt: new Date(start.getTime() + 20 * day), repetitions: 3, intervalDays: 10, deckId: null },
    ]);
    const plan = await service.reviewPlan('user-1', { days: 7, date: '2026-01-05' });
    expect(plan.totalCards).toBe(4);
    expect(plan.overdue).toBe(1);
    expect(plan.dueToday).toBe(1);
    expect(plan.buckets).toHaveLength(7);
    expect(plan.buckets[2]?.dueCount).toBe(1);
    expect(plan.newCards).toBe(1);
    expect(plan.mature).toBe(1);
    expect(plan.learning).toBe(2);
    expect(plan.suggestedDailyReviews).toBe(1); // ceil((1 overdue + 2 in window)/7)
    expect(plan.truncated).toBe(false);
  });
});

describe('StudioService text analysis', () => {
  const notConfigured = () => new HttpException(
    { code: 'AI_NOT_CONFIGURED', message: 'AI is not configured' },
    HttpStatus.SERVICE_UNAVAILABLE,
  );

  it('AI unconfigured: entry kept as ai_not_configured, feedback null, nothing fabricated', async () => {
    const { prisma, ai, service } = make();
    ai.feedback.mockRejectedValue(notConfigured());
    const result = await service.createTextAnalysis('user-1', {
      text: 'I goes to school.', mode: 'writing-analysis', level: 'A2',
    });
    expect(result.status).toBe('ai_not_configured');
    expect(result.feedback).toBeNull();
    expect(result.aiConfigured).toBe(false);
    expect(prisma.textAnalysis.update).toHaveBeenCalledWith({
      where: { id: 'analysis-1' },
      data: { status: 'ai_not_configured', feedback: Prisma.DbNull },
    });
  });

  it('retry while AI is unconfigured returns an honest 503', async () => {
    const { ai, service } = make();
    ai.feedback.mockRejectedValue(notConfigured());
    await expect(service.retryTextAnalysis('user-1', 'analysis-1'))
      .rejects.toMatchObject({ status: 503 });
  });

  it('AI configured: feedback stored and entry completed', async () => {
    const { ai, service } = make();
    const feedback = {
      mode: 'writing-analysis', summary: 'Good effort.', correctedText: 'I go to school.',
      naturalAlternative: null, score: 70, strengths: [], issues: [],
      vocabulary: [], nextSteps: [],
    };
    ai.feedback.mockResolvedValue({ feedback, usage: { messagesUsedToday: 1 } });
    const result = await service.createTextAnalysis('user-1', {
      text: 'I goes to school.', mode: 'writing-analysis',
    });
    expect(result.status).toBe('completed');
    expect(result.feedback).toEqual(feedback);
    expect(result.aiConfigured).toBe(true);
    expect(ai.feedback).toHaveBeenCalledWith('user-1', expect.objectContaining({
      mode: 'writing-analysis', text: 'I goes to school.',
    }));
  });

  it('non-503 AI errors mark the entry failed and propagate', async () => {
    const { prisma, ai, service } = make();
    ai.feedback.mockRejectedValue(new HttpException(
      { code: 'AI_QUOTA_EXCEEDED', message: 'quota' }, HttpStatus.FORBIDDEN,
    ));
    await expect(service.createTextAnalysis('user-1', {
      text: 'Hello world, this is a test.', mode: 'grammar-correction',
    })).rejects.toMatchObject({ status: 403 });
    expect(prisma.textAnalysis.update).toHaveBeenCalledWith({
      where: { id: 'analysis-1' }, data: { status: 'failed' },
    });
  });
});
