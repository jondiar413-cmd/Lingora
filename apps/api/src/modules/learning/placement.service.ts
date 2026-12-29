import { BadRequestException, Injectable } from '@nestjs/common';
import { estimatePlacement, type PlacementAnswer } from '@lingora/shared';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  PLACEMENT_BANK_VERSION, PLACEMENT_QUESTIONS, type PlacementQuestion,
} from './placement-questions';

export const submitPlacementSchema = z.object({
  answers: z.array(z.object({
    questionId: z.string().min(1),
    // null = skipped / not attempted; counts as not correct.
    selectedOptionId: z.string().min(1).nullable(),
  })).min(1).max(PLACEMENT_QUESTIONS.length),
  /** When true (default), the estimate becomes Profile.currentLevel. */
  updateProfile: z.boolean().default(true),
});
export type SubmitPlacementDto = z.infer<typeof submitPlacementSchema>;

/**
 * Deterministic per-question option shuffle. The authored bank lists the
 * correct option first for readability; serving that order would make the
 * test trivially gameable, so options are permuted by a hash of the
 * question id (stable across requests, so option ids stay valid) and
 * option ids encode only the shuffled position, never correctness.
 */
export function shuffledOptions(question: PlacementQuestion): { id: string; text: string; originalIndex: number }[] {
  let seed = 0;
  for (const ch of question.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const order = question.options.map((text, originalIndex) => ({ text, originalIndex }));
  for (let i = order.length - 1; i > 0; i -= 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = order[i] as { text: string; originalIndex: number };
    order[i] = order[j] as { text: string; originalIndex: number };
    order[j] = tmp;
  }
  return order.map((o, position) => ({
    id: `${question.id}-${position}`, text: o.text, originalIndex: o.originalIndex,
  }));
}

/**
 * Placement test A0–C2. Estimation is the pure estimatePlacement() from
 * @lingora/shared; this service owns the bank, scoring against server-side
 * answers, and persistence (PlacementResult + optional profile level).
 */
@Injectable()
export class PlacementService {
  constructor(private readonly prisma: PrismaService) {}

  /** Questions WITHOUT correct answers or explanations. */
  questions() {
    return {
      bankVersion: PLACEMENT_BANK_VERSION,
      totalQuestions: PLACEMENT_QUESTIONS.length,
      levels: [...new Set(PLACEMENT_QUESTIONS.map((q) => q.level))],
      skills: [...new Set(PLACEMENT_QUESTIONS.map((q) => q.skill))],
      note: 'Starter placement bank. Listening items include a transcript until audio is attached; speaking/writing are not measured.',
      questions: PLACEMENT_QUESTIONS.map((q) => ({
        id: q.id,
        level: q.level,
        skill: q.skill,
        prompt: q.prompt,
        options: shuffledOptions(q).map(({ id, text }) => ({ id, text })),
      })),
    };
  }

  async submit(userId: string, dto: SubmitPlacementDto) {
    const byId = new Map(PLACEMENT_QUESTIONS.map((q) => [q.id, q]));
    const seen = new Set<string>();
    const scored: PlacementAnswer[] = [];
    const review: {
      questionId: string; level: string; skill: string;
      correct: boolean; correctOptionId: string; explanation: string;
    }[] = [];
    for (const answer of dto.answers) {
      const question = byId.get(answer.questionId);
      if (!question) throw new BadRequestException(`Unknown question ${answer.questionId}`);
      if (seen.has(answer.questionId)) {
        throw new BadRequestException(`Duplicate answer for question ${answer.questionId}`);
      }
      seen.add(answer.questionId);
      const options = shuffledOptions(question);
      const correctOption = options.find((o) => o.originalIndex === question.correctIndex);
      if (answer.selectedOptionId !== null
        && !options.some((o) => o.id === answer.selectedOptionId)) {
        throw new BadRequestException(
          `Unknown option ${answer.selectedOptionId} for question ${answer.questionId}`,
        );
      }
      const correct = answer.selectedOptionId !== null
        && answer.selectedOptionId === correctOption?.id;
      scored.push({ level: question.level, skill: question.skill, correct });
      review.push({
        questionId: question.id, level: question.level, skill: question.skill,
        correct, correctOptionId: correctOption?.id ?? '', explanation: question.explanation,
      });
    }

    const estimate = estimatePlacement(scored);
    const skillScores = Object.fromEntries(
      estimate.perSkill.map((s) => [s.skill, s.accuracyPercent]),
    );
    const result = await this.prisma.placementResult.create({
      data: {
        userId, level: estimate.level, scorePercent: estimate.scorePercent, skillScores,
      },
    });
    let profileUpdated = false;
    if (dto.updateProfile) {
      // updateMany: a user without a Profile row yet is not an error here.
      const updated = await this.prisma.profile.updateMany({
        where: { userId }, data: { currentLevel: estimate.level },
      });
      profileUpdated = updated.count > 0;
    }
    return {
      resultId: result.id,
      bankVersion: PLACEMENT_BANK_VERSION,
      ...estimate,
      profileUpdated,
      // Explanations/correct options are revealed only after submission.
      review,
    };
  }

  async latest(userId: string) {
    const result = await this.prisma.placementResult.findFirst({
      where: { userId }, orderBy: { createdAt: 'desc' },
    });
    return result ?? null;
  }
}
