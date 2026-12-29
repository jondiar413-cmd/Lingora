import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import type { Skill } from '@prisma/client';
import { scoreQuiz, type QuizAnswer } from '@lingora/shared';
import { cefrLevelSchema } from '../../common/schemas';
import { ApiError } from '../../common/errors/api-error';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ieltsBand, toeflScaled } from '../../common/shared-phase4';
import { STARTER_TEMPLATES, starterTemplateBySlug } from './exam-templates';

const answerSchema = z.object({
  questionId: z.string().min(1),
  selectedOptionId: z.string().min(1).nullable(),
});
export const submitExamSchema = z.object({
  // Empty = submit whatever was autosaved.
  answers: z.array(answerSchema).max(200).default([]),
});
export type SubmitExamDto = z.infer<typeof submitExamSchema>;

export const autosaveSchema = z.object({
  answers: z.array(answerSchema).min(1).max(200),
});
export type AutosaveDto = z.infer<typeof autosaveSchema>;

export const buildExamSchema = z.object({
  skill: z.enum(['listening', 'speaking', 'reading', 'writing', 'grammar', 'vocabulary', 'pronunciation']),
  level: cefrLevelSchema.optional(),
  topic: z.string().min(1).max(80).optional(),
  count: z.number().int().min(1).max(50).default(10),
  timed: z.boolean().default(true),
  durationMinutes: z.number().int().min(1).max(240).optional(),
});
export type BuildExamDto = z.infer<typeof buildExamSchema>;

interface AnswerRow { questionId: string; selectedOptionId: string | null }
interface QuestionRow {
  id: string; skill: string; prompt: string; explanation: string;
  options: Array<{ id: string; text: string; isCorrect?: boolean }>;
}

/**
 * Exam centre: catalog + starter IELTS/TOEFL-style templates, a builder that
 * assembles private exams from the published question bank, timed attempts
 * with autosave, server-side scoring with explanations, and a report with
 * weakness analysis + recommended practice. Band/scaled scores are estimates
 * from @lingora/shared (see common/shared-phase4), never official results.
 * Correct options are never serialised before submission.
 */
@Injectable()
export class ExamsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.exam.findMany({
      where: { status: 'published', deletedAt: null, ownerId: null },
      orderBy: { title: 'asc' },
      select: {
        id: true, slug: true, title: true, type: true, level: true,
        skill: true, topic: true, isTemplate: true, durationMinutes: true,
      },
    });
  }

  /** Starter templates are code-authored; DB rows are materialised on start. */
  templates() {
    return STARTER_TEMPLATES.map((t) => ({
      slug: t.slug, title: t.title, type: t.type, starter: true,
      official: false, durationMinutes: t.durationMinutes,
      instructions: t.instructions,
      sections: t.sections.map((s) => ({
        title: s.title, skill: s.skill, durationMinutes: s.durationMinutes,
        instructions: s.instructions, questionCount: s.questions.length,
      })),
      questionCount: t.sections.reduce((n, s) => n + s.questions.length, 0),
    }));
  }

  private async materialiseTemplate(slug: string) {
    const template = starterTemplateBySlug(slug);
    if (!template) throw new NotFoundException('Exam template not found');
    const existing = await this.prisma.exam.findFirst({
      where: { slug, deletedAt: null },
      include: { questions: { select: { id: true } } },
    });
    if (existing && (existing.questions as unknown[]).length > 0) return existing;
    const exam = existing ?? await this.prisma.exam.create({
      data: {
        slug: template.slug, title: template.title, type: template.type,
        isTemplate: true, status: 'published',
        durationMinutes: template.durationMinutes, instructions: template.instructions,
      },
    });
    let sortOrder = 0;
    for (const section of template.sections) {
      const createdSection = await this.prisma.examSection.create({
        data: {
          examId: exam.id, title: section.title, skill: section.skill as Skill,
          durationMinutes: section.durationMinutes,
          instructions: section.instructions, sortOrder: sortOrder++,
        },
      });
      for (const question of section.questions) {
        await this.prisma.question.create({
          data: {
            examId: exam.id, examSectionId: createdSection.id,
            skill: question.skill as Skill, topic: question.topic,
            prompt: question.prompt, explanation: question.explanation,
            sortOrder: sortOrder++,
            options: {
              create: question.options.map((o, i) => ({
                text: o.text, isCorrect: o.isCorrect, sortOrder: i,
              })),
            },
          },
        });
      }
    }
    return exam;
  }

  async startTemplate(userId: string, slug: string) {
    const exam = await this.materialiseTemplate(slug);
    return this.start(userId, exam.id as string);
  }

  /**
   * Builder: pick published bank questions for skill (+level/topic when the
   * bank has them). If the bank cannot fill the request we say so (422 with
   * the available count) instead of fabricating questions.
   */
  async build(userId: string, dto: BuildExamDto) {
    const baseWhere = {
      deletedAt: null, skill: dto.skill,
      OR: [{ exerciseId: { not: null } }, { examId: { not: null } }],
    };
    const attempts: Array<{ where: Record<string, unknown>; relaxed: string[] }> = [
      {
        where: {
          ...baseWhere,
          ...(dto.level ? { level: dto.level } : {}),
          ...(dto.topic ? { topic: { contains: dto.topic, mode: 'insensitive' } } : {}),
        },
        relaxed: [],
      },
    ];
    if (dto.topic) attempts.push({ where: { ...baseWhere, ...(dto.level ? { level: dto.level } : {}) }, relaxed: ['topic'] });
    if (dto.level) attempts.push({ where: { ...baseWhere }, relaxed: dto.topic ? ['topic', 'level'] : ['level'] });

    let picked: Array<{ id: string }> = [];
    let relaxedFilters: string[] = [];
    for (const attempt of attempts) {
      picked = await this.prisma.question.findMany({
        where: attempt.where, orderBy: { createdAt: 'asc' }, take: dto.count,
        select: { id: true },
      }) as Array<{ id: string }>;
      relaxedFilters = attempt.relaxed;
      if (picked.length >= dto.count) break;
    }
    if (picked.length < dto.count) {
      throw new ApiError(
        'INSUFFICIENT_QUESTIONS',
        `Only ${picked.length} published ${dto.skill} questions are available; ${dto.count} requested`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    const durationMinutes = dto.timed ? (dto.durationMinutes ?? Math.max(5, dto.count * 2)) : 0;
    const exam = await this.prisma.exam.create({
      data: {
        slug: `builder-${randomUUID()}`,
        title: `${dto.skill[0].toUpperCase()}${dto.skill.slice(1)} practice exam${dto.level ? ` (${dto.level})` : ''}`,
        type: 'general', skill: dto.skill, level: dto.level ?? null,
        topic: dto.topic ?? null, ownerId: userId, status: 'published',
        durationMinutes,
        instructions: dto.timed ? `Timed: ${durationMinutes} minutes.` : 'Untimed practice.',
      },
    });
    await this.prisma.examQuestion.createMany({
      data: picked.map((question, i) => ({
        examId: exam.id, questionId: question.id, sortOrder: i,
      })),
    });
    return { exam, questionCount: picked.length, relaxedFilters, timed: dto.timed };
  }

  private async examQuestions(examId: string, withAnswers: boolean): Promise<QuestionRow[]> {
    const optionSelect = withAnswers
      ? { id: true, text: true, isCorrect: true }
      : { id: true, text: true };
    const links = await this.prisma.examQuestion.findMany({
      where: { examId }, orderBy: { sortOrder: 'asc' },
      include: {
        question: {
          include: { options: { orderBy: { sortOrder: 'asc' }, select: optionSelect } },
        },
      },
    }) as Array<{ question: QuestionRow & { deletedAt?: Date | null } }>;
    if (links.length) {
      return links.filter((l) => !l.question.deletedAt).map((l) => l.question);
    }
    return this.prisma.question.findMany({
      where: { examId, deletedAt: null }, orderBy: { sortOrder: 'asc' },
      include: { options: { orderBy: { sortOrder: 'asc' }, select: optionSelect } },
    }) as Promise<QuestionRow[]>;
  }

  async start(userId: string, examId: string) {
    const exam = await this.prisma.exam.findFirst({
      where: {
        id: examId, status: 'published', deletedAt: null,
        OR: [{ ownerId: null }, { ownerId: userId }],
      },
      include: { sections: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!exam) throw new NotFoundException('Exam not found');
    const questions = await this.examQuestions(examId, false);
    const now = new Date();
    const attempt = await this.prisma.examAttempt.create({
      data: {
        userId, examId, status: 'in_progress', startedAt: now,
        expiresAt: exam.durationMinutes > 0
          ? new Date(now.getTime() + exam.durationMinutes * 60_000) : null,
      },
    });
    return {
      attemptId: attempt.id,
      expiresAt: attempt.expiresAt,
      exam: {
        id: exam.id, slug: exam.slug, title: exam.title, type: exam.type,
        level: exam.level, skill: exam.skill, topic: exam.topic,
        isTemplate: exam.isTemplate, starter: Boolean(exam.isTemplate),
        durationMinutes: exam.durationMinutes, instructions: exam.instructions,
        sections: exam.sections,
        questions: questions.map((question) => ({
          id: question.id, skill: question.skill, prompt: question.prompt,
          options: question.options.map((o) => ({ id: o.id, text: o.text })),
        })),
      },
    };
  }

  private async openAttempt(userId: string, attemptId: string) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, userId }, include: { exam: true },
    });
    if (!attempt) throw new NotFoundException('Exam attempt not found');
    if (attempt.submittedAt || attempt.status === 'submitted') {
      throw new ApiError('ATTEMPT_ALREADY_SUBMITTED', 'This attempt has already been submitted', HttpStatus.CONFLICT);
    }
    if (attempt.expiresAt && new Date(attempt.expiresAt) <= new Date()) {
      await this.prisma.examAttempt.update({
        where: { id: attempt.id }, data: { status: 'expired' },
      });
      throw new ApiError('ATTEMPT_EXPIRED', 'The time limit for this attempt has passed', HttpStatus.GONE);
    }
    return attempt;
  }

  /** Merge autosaved answers into the attempt (idempotent per question). */
  async autosave(userId: string, attemptId: string, dto: AutosaveDto) {
    const attempt = await this.openAttempt(userId, attemptId);
    const merged = new Map<string, string | null>();
    for (const a of (attempt.answers as unknown as AnswerRow[]) ?? []) merged.set(a.questionId, a.selectedOptionId);
    for (const a of dto.answers) merged.set(a.questionId, a.selectedOptionId);
    const answers = [...merged.entries()].map(([questionId, selectedOptionId]) => ({ questionId, selectedOptionId }));
    const updated = await this.prisma.examAttempt.update({
      where: { id: attempt.id },
      data: { answers: answers as unknown as object[], lastSavedAt: new Date() },
    });
    return { attemptId: attempt.id, savedCount: answers.length, lastSavedAt: updated.lastSavedAt };
  }

  async submit(userId: string, attemptId: string, dto: SubmitExamDto) {
    const attempt = await this.openAttempt(userId, attemptId);
    const finalAnswers: AnswerRow[] = dto.answers.length
      ? dto.answers
      : ((attempt.answers as unknown as AnswerRow[]) ?? []);
    const questions = await this.examQuestions(attempt.examId, true);
    const answerByQuestion = new Map(finalAnswers.map((a) => [a.questionId, a.selectedOptionId]));
    // Score every exam question; unanswered counts as wrong.
    const scored: QuizAnswer[] = questions.map((question) => ({
      questionId: question.id,
      selectedOptionId: answerByQuestion.get(question.id) ?? null,
      correctOptionId: question.options.find((o) => o.isCorrect)?.id ?? '',
      skill: question.skill,
    }));
    const result = scoreQuiz(scored);
    const examType = attempt.exam.type as string;
    const bandScore = examType === 'ielts' ? ieltsBand(result.scorePercent) : null;
    const scaledScore = examType === 'toefl' ? toeflScaled(result.scorePercent) : null;
    const report = this.buildReport(attempt.exam, questions, answerByQuestion, result, bandScore, scaledScore);
    const updated = await this.prisma.examAttempt.update({
      where: { id: attempt.id },
      data: {
        status: 'submitted', scorePercent: result.scorePercent,
        bandScore, scaledScore,
        answers: finalAnswers as unknown as object[],
        report: report as unknown as object,
        submittedAt: new Date(),
      },
    });
    if (examType === 'placement') {
      const level = result.scorePercent >= 80 ? 'B1' : result.scorePercent >= 55 ? 'A2' : 'A1';
      await this.prisma.placementResult.create({
        data: { userId, level, scorePercent: result.scorePercent, skillScores: result.bySkill as unknown as object },
      });
      await this.prisma.profile.updateMany({ where: { userId }, data: { currentLevel: level } });
    }
    return { attempt: updated, ...result, bandScore, scaledScore, report };
  }

  private buildReport(
    exam: { type: string; isTemplate?: boolean },
    questions: QuestionRow[],
    answerByQuestion: Map<string, string | null>,
    result: ReturnType<typeof scoreQuiz>,
    bandScore: number | null,
    scaledScore: number | null,
  ) {
    const explanations = questions.map((question) => {
      const correct = question.options.find((o) => o.isCorrect);
      const selectedOptionId = answerByQuestion.get(question.id) ?? null;
      return {
        questionId: question.id, skill: question.skill, prompt: question.prompt,
        selectedOptionId,
        correctOptionId: correct?.id ?? null,
        correctOptionText: correct?.text ?? null,
        isCorrect: selectedOptionId !== null && selectedOptionId === correct?.id,
        explanation: question.explanation,
      };
    });
    const recommendedPractice = result.weakSkills.map((skill) => ({
      skill,
      title: `${skill[0].toUpperCase()}${skill.slice(1)} practice`,
      route: `/practice?skill=${encodeURIComponent(skill)}`,
      reason: `Scored below 60% on ${skill} questions in this exam`,
    }));
    return {
      examType: exam.type,
      starter: Boolean(exam.isTemplate),
      estimateDisclaimer: exam.type === 'ielts' || exam.type === 'toefl'
        ? 'Band/scaled score is an estimate from a starter practice set, not an official result.'
        : null,
      scorePercent: result.scorePercent,
      correct: result.correct, total: result.total,
      bandScore, scaledScore,
      bySkill: result.bySkill,
      weakSkills: result.weakSkills,
      explanations,
      recommendedPractice,
    };
  }

  async report(userId: string, attemptId: string) {
    const attempt = await this.prisma.examAttempt.findFirst({
      where: { id: attemptId, userId }, include: { exam: { select: { title: true, type: true, isTemplate: true } } },
    });
    if (!attempt) throw new NotFoundException('Exam attempt not found');
    if (!attempt.submittedAt) {
      throw new ApiError('ATTEMPT_NOT_SUBMITTED', 'Submit the attempt before requesting its report', HttpStatus.CONFLICT);
    }
    return {
      attemptId: attempt.id, exam: attempt.exam,
      scorePercent: attempt.scorePercent, bandScore: attempt.bandScore,
      scaledScore: attempt.scaledScore, submittedAt: attempt.submittedAt,
      report: attempt.report,
    };
  }

  history(userId: string) {
    return this.prisma.examAttempt.findMany({
      where: { userId }, orderBy: { createdAt: 'desc' }, take: 50,
      include: { exam: { select: { title: true, type: true, isTemplate: true } } },
    });
  }
}
