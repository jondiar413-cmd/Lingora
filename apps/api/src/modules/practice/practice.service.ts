import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  buildWeaknessReport, scheduleSrs, scoreQuiz,
  type QuizAnswer, type SrsGrade,
} from '@lingora/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

export const submitQuizSchema = z.object({
  exerciseId: z.string().min(1),
  answers: z.array(z.object({
    questionId: z.string().min(1),
    selectedOptionId: z.string().min(1).nullable(),
  })).min(1).max(100),
});
export type SubmitQuizDto = z.infer<typeof submitQuizSchema>;

export const reviewFlashcardSchema = z.object({
  grade: z.number().int().min(0).max(5),
});
export type ReviewFlashcardDto = z.infer<typeof reviewFlashcardSchema>;

export const createFlashcardSchema = z.object({
  front: z.string().min(1).max(500),
  back: z.string().min(1).max(2000),
  vocabularyEntryId: z.string().min(1).optional(),
});
export type CreateFlashcardDto = z.infer<typeof createFlashcardSchema>;

@Injectable()
export class PracticeService {
  constructor(private readonly prisma: PrismaService) {}

  /** Questions for an exercise, WITHOUT isCorrect flags. */
  async exerciseQuestions(exerciseId: string) {
    const exercise = await this.prisma.exercise.findFirst({
      where: { id: exerciseId, status: 'published', deletedAt: null },
      include: { questions: { where: { deletedAt: null }, orderBy: { sortOrder: 'asc' },
        include: { options: { orderBy: { sortOrder: 'asc' }, select: { id: true, text: true } } } } },
    });
    if (!exercise) throw new NotFoundException('Exercise not found');
    return exercise;
  }

  /**
   * Scores server-side with the shared scoreQuiz() so client and server can
   * never disagree; correct answers are read from the DB, never trusted
   * from the request.
   */
  async submitQuiz(userId: string, dto: SubmitQuizDto) {
    const questions = await this.prisma.question.findMany({
      where: { exerciseId: dto.exerciseId, deletedAt: null },
      include: { options: { where: { isCorrect: true }, select: { id: true } } },
    });
    if (!questions.length) throw new NotFoundException('Exercise has no questions');
    const byId = new Map(questions.map((q) => [q.id, q]));
    const answers: QuizAnswer[] = dto.answers.map((a) => {
      const q = byId.get(a.questionId);
      if (!q) throw new BadRequestException(`Unknown question ${a.questionId}`);
      return {
        questionId: a.questionId, selectedOptionId: a.selectedOptionId,
        correctOptionId: q.options[0]?.id ?? '', skill: q.skill,
      };
    });
    const result = scoreQuiz(answers);
    const attempt = await this.prisma.attempt.create({
      data: {
        userId, exerciseId: dto.exerciseId, scorePercent: result.scorePercent,
        correctCount: result.correct, totalCount: result.total,
        weakSkills: result.weakSkills, answers: dto.answers as unknown as object[],
      },
    });
    // Explanations are revealed only after submission.
    const explanations = questions.map((q) => ({
      questionId: q.id, correctOptionId: q.options[0]?.id ?? null, explanation: q.explanation,
    }));
    return { attemptId: attempt.id, ...result, explanations };
  }

  createFlashcard(userId: string, dto: CreateFlashcardDto) {
    // One card per (user, vocabulary entry): upsert instead of violating the
    // unique constraint when the word was already saved via the dictionary.
    if (dto.vocabularyEntryId) {
      return this.prisma.flashcard.upsert({
        where: { userId_vocabularyEntryId: { userId, vocabularyEntryId: dto.vocabularyEntryId } },
        update: { front: dto.front, back: dto.back, deletedAt: null },
        create: { userId, ...dto },
      });
    }
    return this.prisma.flashcard.create({ data: { userId, ...dto } });
  }

  dueFlashcards(userId: string, limit = 50) {
    return this.prisma.flashcard.findMany({
      where: { userId, deletedAt: null, dueAt: { lte: new Date() } },
      orderBy: { dueAt: 'asc' }, take: Math.min(limit, 100),
    });
  }

  /** Advances SM-2 state with the shared scheduleSrs() and logs the review. */
  async reviewFlashcard(userId: string, flashcardId: string, grade: number) {
    const card = await this.prisma.flashcard.findFirst({ where: { id: flashcardId, userId, deletedAt: null } });
    if (!card) throw new NotFoundException('Flashcard not found');
    const next = scheduleSrs(
      { repetitions: card.repetitions, intervalDays: card.intervalDays,
        easeFactor: card.easeFactor, dueAt: card.dueAt.toISOString() },
      grade as SrsGrade,
    );
    const [updated] = await this.prisma.$transaction([
      this.prisma.flashcard.update({
        where: { id: card.id },
        data: { repetitions: next.repetitions, intervalDays: next.intervalDays,
          easeFactor: next.easeFactor, dueAt: new Date(next.dueAt) },
      }),
      this.prisma.srsReview.create({ data: { flashcardId: card.id, userId, grade } }),
    ]);
    return updated;
  }

  /**
   * Weak skills + next-practice recommendations. This method only gathers
   * signals (recent quiz weakSkills, exam scores, rolling skill mastery,
   * stored AI feedback issue types); ranking/recommendation logic is the
   * pure buildWeaknessReport() in @lingora/shared.
   */
  async recommendations(userId: string) {
    const [attempts, examAttempts, skillProgress, feedbackMessages] = await Promise.all([
      this.prisma.attempt.findMany({
        where: { userId }, orderBy: { createdAt: 'desc' }, take: 20,
        select: { weakSkills: true, scorePercent: true },
      }),
      this.prisma.examAttempt.findMany({
        where: { userId, scorePercent: { not: null } },
        orderBy: { createdAt: 'desc' }, take: 10,
        select: { scorePercent: true },
      }),
      this.prisma.skillProgress.findMany({
        where: { userId },
        select: { skill: true, mastery: true, xp: true },
      }),
      // Feedback JSON lives on assistant messages; filter in JS because
      // "Json is not null" filters are awkward across Prisma versions.
      this.prisma.aiMessage.findMany({
        where: { role: 'assistant', conversation: { userId, deletedAt: null } },
        orderBy: { createdAt: 'desc' }, take: 50,
        select: { feedback: true },
      }),
    ]);
    const aiFeedbackIssueTypes: string[] = [];
    for (const message of feedbackMessages) {
      const feedback = message.feedback as { issues?: Array<{ type?: unknown }> } | null;
      for (const issue of feedback?.issues ?? []) {
        if (typeof issue.type === 'string') aiFeedbackIssueTypes.push(issue.type);
      }
    }
    return buildWeaknessReport({
      attempts,
      examAttempts,
      skillProgress: skillProgress.map((p) => ({
        skill: String(p.skill), mastery: p.mastery, xp: p.xp,
      })),
      aiFeedbackIssueTypes,
    });
  }
}
