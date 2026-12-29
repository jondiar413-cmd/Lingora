import {
  BadRequestException, HttpException, HttpStatus, Injectable, NotFoundException,
} from '@nestjs/common';
import {
  STRUCTURED_FEEDBACK_MODES, scoreQuiz,
  type FeedbackMode, type QuizAnswer,
} from '@lingora/shared';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { ApiError } from '../../common/errors/api-error';
import { PrismaService } from '../../common/prisma/prisma.service';
import { cefrLevelSchema } from '../../common/schemas';
import { AiGatewayService } from '../ai-gateway/ai-gateway.service';

const tagsSchema = z.array(z.string().trim().min(1).max(50)).max(20).default([]);
const paginationSchema = {
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
};

export const createNoteSchema = z.object({
  title: z.string().trim().max(200).default(''),
  body: z.string().max(20_000).default(''),
  tags: tagsSchema,
  pinned: z.boolean().default(false),
}).refine((v) => v.title.length > 0 || v.body.trim().length > 0, {
  message: 'A note needs a title or a body',
});
export type CreateNoteDto = z.infer<typeof createNoteSchema>;
export const updateNoteSchema = z.object({
  title: z.string().trim().max(200).optional(),
  body: z.string().max(20_000).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  pinned: z.boolean().optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateNoteDto = z.infer<typeof updateNoteSchema>;
export const listNotesQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  pinned: z.coerce.boolean().optional(),
  ...paginationSchema,
});
export type ListNotesQuery = z.infer<typeof listNotesQuerySchema>;

export const createDeckSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).default(''),
});
export type CreateDeckDto = z.infer<typeof createDeckSchema>;
export const updateDeckSchema = createDeckSchema.partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateDeckDto = z.infer<typeof updateDeckSchema>;

export const createStudioFlashcardSchema = z.object({
  front: z.string().trim().min(1).max(500),
  back: z.string().trim().min(1).max(2000),
  deckId: z.string().min(1).optional(),
});
export type CreateStudioFlashcardDto = z.infer<typeof createStudioFlashcardSchema>;
export const updateStudioFlashcardSchema = z.object({
  front: z.string().trim().min(1).max(500).optional(),
  back: z.string().trim().min(1).max(2000).optional(),
  // null unfiles the card from its deck.
  deckId: z.string().min(1).nullable().optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateStudioFlashcardDto = z.infer<typeof updateStudioFlashcardSchema>;
export const listFlashcardsQuerySchema = z.object({
  deckId: z.string().min(1).optional(),
  dueOnly: z.coerce.boolean().optional(),
  ...paginationSchema,
});
export type ListFlashcardsQuery = z.infer<typeof listFlashcardsQuerySchema>;

const skillSchema = z.enum([
  'listening', 'speaking', 'reading', 'writing', 'grammar', 'vocabulary', 'pronunciation',
]);
export const customQuizQuestionSchema = z.object({
  prompt: z.string().trim().min(1).max(2000),
  explanation: z.string().trim().max(2000).default(''),
  skill: skillSchema.optional(),
  level: cefrLevelSchema.optional(),
  options: z.array(z.object({
    text: z.string().trim().min(1).max(500),
    isCorrect: z.boolean().default(false),
  })).min(2).max(6),
}).refine((q) => q.options.filter((o) => o.isCorrect).length === 1, {
  message: 'Each question needs exactly one correct option',
});
export const createCustomQuizSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(1000).default(''),
  questions: z.array(customQuizQuestionSchema).min(1).max(50),
});
export type CreateCustomQuizDto = z.infer<typeof createCustomQuizSchema>;
export const updateCustomQuizSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(1000).optional(),
  // When present, questions are replaced wholesale (builder save).
  questions: z.array(customQuizQuestionSchema).min(1).max(50).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateCustomQuizDto = z.infer<typeof updateCustomQuizSchema>;
export const attemptCustomQuizSchema = z.object({
  answers: z.array(z.object({
    questionId: z.string().min(1),
    selectedOptionId: z.string().min(1).nullable(),
  })).max(50).default([]),
});
export type AttemptCustomQuizDto = z.infer<typeof attemptCustomQuizSchema>;

export const savedContentKindSchema = z.enum(
  ['lesson', 'course', 'vocabulary', 'exam', 'external'],
);
export const createSavedContentSchema = z.object({
  kind: savedContentKindSchema,
  refId: z.string().trim().min(1).max(500),
  title: z.string().trim().max(300).default(''),
  url: z.string().url().max(2000).optional(),
  note: z.string().trim().max(2000).default(''),
  tags: tagsSchema,
}).refine((v) => v.kind !== 'external' || Boolean(v.url), {
  message: 'External saved content needs a url',
});
export type CreateSavedContentDto = z.infer<typeof createSavedContentSchema>;
export const updateSavedContentSchema = z.object({
  title: z.string().trim().max(300).optional(),
  note: z.string().trim().max(2000).optional(),
  tags: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateSavedContentDto = z.infer<typeof updateSavedContentSchema>;
export const listSavedContentQuerySchema = z.object({
  kind: savedContentKindSchema.optional(),
  ...paginationSchema,
});
export type ListSavedContentQuery = z.infer<typeof listSavedContentQuerySchema>;

export const reviewPlanQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(30).default(7),
  // Client-local start date (YYYY-MM-DD); buckets are UTC days from it.
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
export type ReviewPlanQuery = z.infer<typeof reviewPlanQuerySchema>;

const structuredModeSchema = z.enum(
  [...STRUCTURED_FEEDBACK_MODES] as [
    Exclude<FeedbackMode, 'chat'>, ...Exclude<FeedbackMode, 'chat'>[],
  ],
);
export const createTextAnalysisSchema = z.object({
  text: z.string().trim().min(1).max(8000),
  mode: structuredModeSchema.default('writing-analysis'),
  level: cefrLevelSchema.optional(),
});
export type CreateTextAnalysisDto = z.infer<typeof createTextAnalysisSchema>;

interface StoredOption { id: string; text: string; isCorrect: boolean }

function storedOptions(
  options: { text: string; isCorrect: boolean }[],
): StoredOption[] {
  return options.map((o, i) => ({ id: `o${i}`, text: o.text, isCorrect: o.isCorrect }));
}

function parseStoredOptions(value: unknown): StoredOption[] {
  if (!Array.isArray(value)) return [];
  return value.filter((o): o is StoredOption => Boolean(
    o && typeof o === 'object'
    && typeof (o as StoredOption).id === 'string'
    && typeof (o as StoredOption).text === 'string',
  )).map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect === true }));
}

/**
 * Personal Learning Studio: learner-owned notes, flashcard decks/cards,
 * custom quizzes, saved-content library, SRS review plan and text
 * analysis. Every query is scoped to the owner; a non-owner sees the same
 * 404 as a missing id. Deletes are soft (deletedAt), matching the rest of
 * the API. Text analysis delegates to AiGatewayService.feedback: when AI
 * is not configured server-side the entry is kept as ai_not_configured
 * with feedback null — feedback is never fabricated.
 */
@Injectable()
export class StudioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiGatewayService,
  ) {}

  // ----------------------------------------------------------------- notes
  createNote(userId: string, dto: CreateNoteDto) {
    return this.prisma.personalNote.create({ data: { userId, ...dto } });
  }

  listNotes(userId: string, query: ListNotesQuery) {
    return this.prisma.personalNote.findMany({
      where: {
        userId, deletedAt: null,
        ...(query.pinned !== undefined ? { pinned: query.pinned } : {}),
        ...(query.q ? {
          OR: [
            { title: { contains: query.q, mode: 'insensitive' as const } },
            { body: { contains: query.q, mode: 'insensitive' as const } },
          ],
        } : {}),
      },
      orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
      take: query.limit, skip: query.offset,
    });
  }

  async getNote(userId: string, id: string) {
    const note = await this.prisma.personalNote.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!note) throw new NotFoundException('Note not found');
    return note;
  }

  async updateNote(userId: string, id: string, dto: UpdateNoteDto) {
    await this.getNote(userId, id);
    return this.prisma.personalNote.update({ where: { id }, data: dto });
  }

  async deleteNote(userId: string, id: string) {
    const { count } = await this.prisma.personalNote.updateMany({
      where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Note not found');
    return { deleted: true };
  }

  // ----------------------------------------------------------------- decks
  createDeck(userId: string, dto: CreateDeckDto) {
    return this.prisma.flashcardDeck.create({ data: { userId, ...dto } });
  }

  listDecks(userId: string) {
    return this.prisma.flashcardDeck.findMany({
      where: { userId, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      include: { _count: { select: { cards: { where: { deletedAt: null } } } } },
    });
  }

  async getDeck(userId: string, id: string) {
    const deck = await this.prisma.flashcardDeck.findFirst({
      where: { id, userId, deletedAt: null },
      include: { _count: { select: { cards: { where: { deletedAt: null } } } } },
    });
    if (!deck) throw new NotFoundException('Deck not found');
    return deck;
  }

  async updateDeck(userId: string, id: string, dto: UpdateDeckDto) {
    await this.getDeck(userId, id);
    return this.prisma.flashcardDeck.update({ where: { id }, data: dto });
  }

  /** Soft-delete the deck; its cards are unfiled, not deleted. */
  async deleteDeck(userId: string, id: string) {
    await this.getDeck(userId, id);
    const [, deck] = await this.prisma.$transaction([
      this.prisma.flashcard.updateMany({
        where: { deckId: id, userId }, data: { deckId: null },
      }),
      this.prisma.flashcardDeck.update({
        where: { id }, data: { deletedAt: new Date() },
      }),
    ]);
    return { deleted: true, deck };
  }

  // ------------------------------------------------------------- flashcards
  async createFlashcard(userId: string, dto: CreateStudioFlashcardDto) {
    if (dto.deckId) await this.getDeck(userId, dto.deckId);
    return this.prisma.flashcard.create({
      data: { userId, front: dto.front, back: dto.back, deckId: dto.deckId ?? null },
    });
  }

  listFlashcards(userId: string, query: ListFlashcardsQuery) {
    return this.prisma.flashcard.findMany({
      where: {
        userId, deletedAt: null,
        ...(query.deckId ? { deckId: query.deckId } : {}),
        ...(query.dueOnly ? { dueAt: { lte: new Date() } } : {}),
      },
      orderBy: { dueAt: 'asc' },
      take: query.limit, skip: query.offset,
    });
  }

  async updateFlashcard(userId: string, id: string, dto: UpdateStudioFlashcardDto) {
    const card = await this.prisma.flashcard.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!card) throw new NotFoundException('Flashcard not found');
    if (dto.deckId) await this.getDeck(userId, dto.deckId);
    return this.prisma.flashcard.update({ where: { id }, data: dto });
  }

  async deleteFlashcard(userId: string, id: string) {
    const { count } = await this.prisma.flashcard.updateMany({
      where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Flashcard not found');
    return { deleted: true };
  }

  // ----------------------------------------------------------- custom quiz
  createQuiz(userId: string, dto: CreateCustomQuizDto) {
    return this.prisma.customQuiz.create({
      data: {
        userId, title: dto.title, description: dto.description,
        questions: {
          create: dto.questions.map((q, i) => ({
            prompt: q.prompt, explanation: q.explanation,
            skill: q.skill ?? null, level: q.level ?? null,
            options: storedOptions(q.options) as unknown as Prisma.InputJsonValue, sortOrder: i,
          })),
        },
      },
      include: { questions: { orderBy: { sortOrder: 'asc' } } },
    });
  }

  listQuizzes(userId: string) {
    return this.prisma.customQuiz.findMany({
      where: { userId, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: { select: { questions: true, attempts: true } },
      },
    });
  }

  /** Builder view (owner only): includes correct options for editing. */
  async getQuiz(userId: string, id: string) {
    const quiz = await this.prisma.customQuiz.findFirst({
      where: { id, userId, deletedAt: null },
      include: { questions: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!quiz) throw new NotFoundException('Quiz not found');
    return quiz;
  }

  /** Take view: correct flags and explanations stripped until submission. */
  async takeQuiz(userId: string, id: string) {
    const quiz = await this.getQuiz(userId, id);
    return {
      id: quiz.id, title: quiz.title, description: quiz.description,
      questions: quiz.questions.map((q: {
        id: string; prompt: string; skill: string | null;
        level: string | null; options: unknown; sortOrder: number;
      }) => ({
        id: q.id, prompt: q.prompt, skill: q.skill, level: q.level,
        sortOrder: q.sortOrder,
        options: parseStoredOptions(q.options).map(({ id: oid, text }) => ({ id: oid, text })),
      })),
    };
  }

  async updateQuiz(userId: string, id: string, dto: UpdateCustomQuizDto) {
    await this.getQuiz(userId, id);
    const { questions, ...fields } = dto;
    if (questions) {
      await this.prisma.$transaction([
        this.prisma.customQuizQuestion.deleteMany({ where: { quizId: id } }),
        ...questions.map((q, i) => this.prisma.customQuizQuestion.create({
          data: {
            quizId: id, prompt: q.prompt, explanation: q.explanation,
            skill: q.skill ?? null, level: q.level ?? null,
            options: storedOptions(q.options) as unknown as Prisma.InputJsonValue, sortOrder: i,
          },
        })),
      ]);
    }
    if (Object.keys(fields).length > 0) {
      await this.prisma.customQuiz.update({ where: { id }, data: fields });
    }
    return this.getQuiz(userId, id);
  }

  async deleteQuiz(userId: string, id: string) {
    const { count } = await this.prisma.customQuiz.updateMany({
      where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Quiz not found');
    return { deleted: true };
  }

  /**
   * Score an attempt server-side with the shared scoreQuiz(). Unanswered
   * questions count as wrong (total = all questions). Explanations and
   * correct options are revealed only in this response.
   */
  async attemptQuiz(userId: string, id: string, dto: AttemptCustomQuizDto) {
    const quiz = await this.getQuiz(userId, id);
    const questions = quiz.questions as {
      id: string; explanation: string; skill: string | null; options: unknown;
    }[];
    const byId = new Map(questions.map((q) => [q.id, q]));
    const selected = new Map<string, string | null>();
    for (const answer of dto.answers) {
      const question = byId.get(answer.questionId);
      if (!question) throw new BadRequestException(`Unknown question ${answer.questionId}`);
      if (selected.has(answer.questionId)) {
        throw new BadRequestException(`Duplicate answer for question ${answer.questionId}`);
      }
      if (answer.selectedOptionId !== null
        && !parseStoredOptions(question.options)
          .some((o) => o.id === answer.selectedOptionId)) {
        throw new BadRequestException(
          `Unknown option ${answer.selectedOptionId} for question ${answer.questionId}`,
        );
      }
      selected.set(answer.questionId, answer.selectedOptionId);
    }
    const answers: QuizAnswer[] = questions.map((q) => ({
      questionId: q.id,
      selectedOptionId: selected.get(q.id) ?? null,
      correctOptionId: parseStoredOptions(q.options).find((o) => o.isCorrect)?.id ?? '',
      skill: q.skill ?? undefined,
    }));
    const result = scoreQuiz(answers);
    const attempt = await this.prisma.customQuizAttempt.create({
      data: {
        userId, quizId: id, scorePercent: result.scorePercent,
        correctCount: result.correct, totalCount: result.total,
        weakSkills: result.weakSkills,
        answers: answers.map((a) => ({
          questionId: a.questionId, selectedOptionId: a.selectedOptionId,
        })),
      },
    });
    return {
      attemptId: attempt.id, quizId: id, ...result,
      review: questions.map((q) => ({
        questionId: q.id,
        correctOptionId: parseStoredOptions(q.options).find((o) => o.isCorrect)?.id ?? null,
        explanation: q.explanation,
      })),
    };
  }

  async listQuizAttempts(userId: string, id: string) {
    await this.getQuiz(userId, id);
    return this.prisma.customQuizAttempt.findMany({
      where: { quizId: id, userId },
      orderBy: { createdAt: 'desc' }, take: 50,
    });
  }

  // --------------------------------------------------------- saved library
  /** Upsert by (kind, refId): re-saving updates metadata and revives. */
  saveContent(userId: string, dto: CreateSavedContentDto) {
    const data = {
      title: dto.title, url: dto.url ?? null, note: dto.note,
      tags: dto.tags, deletedAt: null,
    };
    return this.prisma.savedContent.upsert({
      where: { userId_kind_refId: { userId, kind: dto.kind, refId: dto.refId } },
      update: data,
      create: { userId, kind: dto.kind, refId: dto.refId, ...data },
    });
  }

  listSavedContent(userId: string, query: ListSavedContentQuery) {
    return this.prisma.savedContent.findMany({
      where: {
        userId, deletedAt: null,
        ...(query.kind ? { kind: query.kind } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: query.limit, skip: query.offset,
    });
  }

  async updateSavedContent(userId: string, id: string, dto: UpdateSavedContentDto) {
    const existing = await this.prisma.savedContent.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!existing) throw new NotFoundException('Saved content not found');
    return this.prisma.savedContent.update({ where: { id }, data: dto });
  }

  async deleteSavedContent(userId: string, id: string) {
    const { count } = await this.prisma.savedContent.updateMany({
      where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Saved content not found');
    return { deleted: true };
  }

  // ------------------------------------------------------------ review plan
  /**
   * Personal SRS queue summary: overdue / due-today / per-day upcoming
   * buckets, card maturity, and due-now counts per deck. Buckets are UTC
   * days starting at `date` (client-local date) or today. Aggregation is
   * in JS over at most 5000 cards; `truncated` flags larger libraries.
   */
  async reviewPlan(userId: string, query: ReviewPlanQuery) {
    const start = new Date(`${query.date ?? new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    const now = new Date();
    const cards = await this.prisma.flashcard.findMany({
      where: { userId, deletedAt: null },
      select: { dueAt: true, repetitions: true, intervalDays: true, deckId: true },
      orderBy: { dueAt: 'asc' },
      take: 5000,
    }) as { dueAt: Date; repetitions: number; intervalDays: number; deckId: string | null }[];

    const dayMs = 86_400_000;
    const buckets = Array.from({ length: query.days }, (_, i) => ({
      date: new Date(start.getTime() + i * dayMs).toISOString().slice(0, 10),
      dueCount: 0,
    }));
    let overdue = 0;
    let dueNow = 0;
    let newCards = 0;
    let learning = 0;
    let mature = 0;
    const dueByDeck = new Map<string, number>();
    for (const card of cards) {
      const due = new Date(card.dueAt);
      if (due <= now) {
        dueNow += 1;
        const key = card.deckId ?? 'unfiled';
        dueByDeck.set(key, (dueByDeck.get(key) ?? 0) + 1);
      }
      if (due < start) overdue += 1;
      else {
        const index = Math.floor((due.getTime() - start.getTime()) / dayMs);
        if (index < buckets.length) {
          const bucket = buckets[index] as { date: string; dueCount: number };
          bucket.dueCount += 1;
        }
      }
      if (card.repetitions === 0) newCards += 1;
      else if (card.intervalDays >= 21) mature += 1;
      else learning += 1;
    }
    const dueWithinWindow = overdue
      + buckets.reduce((sum, b) => sum + b.dueCount, 0);
    return {
      startDate: buckets[0]?.date ?? start.toISOString().slice(0, 10),
      days: query.days,
      totalCards: cards.length,
      truncated: cards.length >= 5000,
      dueNow,
      overdue,
      dueToday: buckets[0]?.dueCount ?? 0,
      buckets,
      newCards,
      learning,
      mature,
      dueByDeck: [...dueByDeck.entries()]
        .map(([deckId, count]) => ({ deckId, dueCount: count }))
        .sort((a, b) => b.dueCount - a.dueCount),
      suggestedDailyReviews: Math.ceil(dueWithinWindow / query.days),
    };
  }

  // ---------------------------------------------------------- text analysis
  /**
   * Create a text-analysis entry and run AI feedback when configured.
   * When AI is not configured server-side this returns the persisted entry
   * with status ai_not_configured and feedback null (honest state, no
   * fabricated feedback); POST .../retry then returns 503 until AI is
   * configured. Other AI errors (quota, upstream) mark the entry failed
   * and propagate.
   */
  async createTextAnalysis(userId: string, dto: CreateTextAnalysisDto) {
    const entry = await this.prisma.textAnalysis.create({
      data: {
        userId, text: dto.text, mode: dto.mode,
        level: dto.level ?? null, status: 'pending_ai',
      },
    });
    return this.runTextAnalysis(userId, entry, false);
  }

  listTextAnalyses(userId: string) {
    return this.prisma.textAnalysis.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' }, take: 50,
    });
  }

  async getTextAnalysis(userId: string, id: string) {
    const entry = await this.prisma.textAnalysis.findFirst({
      where: { id, userId, deletedAt: null },
    });
    if (!entry) throw new NotFoundException('Text analysis not found');
    return entry;
  }

  async retryTextAnalysis(userId: string, id: string) {
    const entry = await this.getTextAnalysis(userId, id);
    if (entry.status === 'completed') return { ...entry, aiConfigured: true };
    return this.runTextAnalysis(userId, entry, true);
  }

  async deleteTextAnalysis(userId: string, id: string) {
    const { count } = await this.prisma.textAnalysis.updateMany({
      where: { id, userId, deletedAt: null }, data: { deletedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Text analysis not found');
    return { deleted: true };
  }

  private async runTextAnalysis(
    userId: string,
    entry: {
      id: string; text: string; mode: string;
      level: string | null; status: string;
    },
    isRetry: boolean,
  ) {
    try {
      const { feedback, usage } = await this.ai.feedback(userId, {
        mode: entry.mode as Exclude<FeedbackMode, 'chat'>,
        text: entry.text,
        level: (entry.level ?? undefined) as never,
      });
      const updated = await this.prisma.textAnalysis.update({
        where: { id: entry.id },
        data: { status: 'completed', feedback: feedback as unknown as object },
      });
      return { ...updated, aiConfigured: true, usage };
    } catch (err) {
      const notConfigured = err instanceof HttpException
        && err.getStatus() === HttpStatus.SERVICE_UNAVAILABLE;
      if (notConfigured) {
        const updated = await this.prisma.textAnalysis.update({
          where: { id: entry.id },
          data: { status: 'ai_not_configured', feedback: Prisma.DbNull },
        });
        if (isRetry) {
          throw new ApiError(
            'AI_NOT_CONFIGURED',
            'AI feedback is not configured on the server yet; the entry is saved and can be retried later.',
            HttpStatus.SERVICE_UNAVAILABLE,
          );
        }
        return { ...updated, feedback: null, aiConfigured: false, usage: null };
      }
      await this.prisma.textAnalysis.update({
        where: { id: entry.id }, data: { status: 'failed' },
      });
      throw err;
    }
  }
}
