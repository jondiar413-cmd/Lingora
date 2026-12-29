import {
  BadRequestException, ForbiddenException, HttpException, HttpStatus,
  Inject, Injectable, NotFoundException, Optional,
} from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import {
  DIFFICULTY_LEVELS, FEEDBACK_MODES, SCENARIOS, isDifficulty, planById,
  scenarioById, tutorById, TUTORS,
  type CefrLevel, type Difficulty, type FeedbackMode, type PlanId,
  type StructuredFeedback, type TutorPersona,
} from '@lingora/shared';
import { isAiConfigured, isSttConfigured, isTtsConfigured } from '../../common/config/env';
import { MetricsService } from '../../common/observability/metrics.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { cefrLevelSchema } from '../../common/schemas';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import {
  AI_PROVIDER, AiNotConfiguredError, AiRateLimitError, AiTimeoutError,
  AiUpstreamError, type AiChatMessage, type AiChatResult, type AiProvider,
} from './ai-provider.interface';
import {
  difficultyInstruction, feedbackModeInstruction, levelInstruction,
  systemPromptForScenario, systemPromptForTutor,
} from './tutor-prompts';

const difficultySchema = z.enum(
  [...DIFFICULTY_LEVELS] as [Difficulty, ...Difficulty[]],
);
const feedbackModeSchema = z.enum(
  [...FEEDBACK_MODES] as [FeedbackMode, ...FeedbackMode[]],
);

export const aiChatSchema = z.object({
  tutorId: z.string().min(1),
  message: z.string().min(1).max(4000),
  conversationId: z.string().min(1).optional(),
  scenarioId: z.string().min(1).optional(),
  difficulty: difficultySchema.optional(),
  level: cefrLevelSchema.optional(),
  mode: feedbackModeSchema.optional(),
});
export type AiChatDto = z.infer<typeof aiChatSchema>;

export const createConversationSchema = z.object({
  tutorId: z.string().min(1),
  scenarioId: z.string().min(1).optional(),
  difficulty: difficultySchema.optional(),
  level: cefrLevelSchema.optional(),
});
export type CreateConversationDto = z.infer<typeof createConversationSchema>;

export const aiFeedbackSchema = z.object({
  mode: feedbackModeSchema.refine((m) => m !== 'chat', {
    message: 'mode must be a structured-feedback mode (not chat)',
  }),
  text: z.string().min(1).max(8000),
  level: cefrLevelSchema.optional(),
  tutorId: z.string().min(1).optional(),
});
export type AiFeedbackDto = z.infer<typeof aiFeedbackSchema>;

export interface QuotaInfo {
  plan: PlanId;
  limit: number;
  used: number;
  remaining: number;
  resetAt: string;
}

const HISTORY_LIMIT = 20;
/** Approx. character budget for history sent to the provider. */
const HISTORY_CHAR_BUDGET = 12_000;
/** AiUsage features that count against the daily AI message quota. */
const MESSAGE_FEATURES = [...FEEDBACK_MODES];

/**
 * Tutor chat orchestration: persona (from @lingora/shared TUTORS) + quota
 * (shared PLANS via SubscriptionsService) + persistence + AiUsage.
 * System prompts (tutor, scenario, feedback-mode) are defined server-side
 * only in ./tutor-prompts.ts (never in @lingora/shared, which ships in the
 * client bundle); clients only ever see public metadata.
 *
 * Structured feedback: non-chat modes instruct the model to return JSON
 * only. It is Zod-parsed with lenient per-field fallbacks. If parsing
 * fails, feedback is null and the raw model reply is preserved as `reply`
 * (chat) — structured fields are never fabricated. The one exception is
 * POST /ai/feedback, whose contract has no raw-reply field: there a
 * minimal feedback object is synthesised with summary = raw model text
 * and every other field empty/null.
 */
@Injectable()
export class AiGatewayService {
  constructor(
    @Inject(AI_PROVIDER) private readonly provider: AiProvider,
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  /** Public persona list. TUTORS carries no prompt; prompts stay server-side. */
  listTutors() {
    return TUTORS.map((t) => ({ ...t }));
  }

  /** Public scenario metadata only — scenario prompts never leave the server. */
  listScenarios() {
    return SCENARIOS.map((s) => ({
      id: s.id, title: s.title, description: s.description, minLevel: s.minLevel,
    }));
  }

  async status(userId: string) {
    const ai = isAiConfigured();
    return {
      configured: ai,
      features: {
        chat: ai,
        feedback: ai,
        stt: isSttConfigured(),
        tts: isTtsConfigured(),
      },
      quota: await this.quota(userId),
    };
  }

  // ---------------------------------------------------------- conversations

  async createConversation(userId: string, dto: CreateConversationDto) {
    const tutor = this.requireTutor(dto.tutorId);
    if (dto.scenarioId) this.requireScenario(dto.scenarioId);
    await this.assertTutorAccess(userId, tutor);
    const row = await this.insertConversation(userId, tutor, dto);
    return this.conversationView(row);
  }

  async listConversations(userId: string, tutorId?: string) {
    const rows = await this.prisma.aiConversation.findMany({
      where: {
        userId, deletedAt: null,
        ...(tutorId ? { tutor: { slug: tutorId } } : {}),
      },
      orderBy: { updatedAt: 'desc' }, take: 50,
      include: { tutor: { select: { slug: true } }, _count: { select: { messages: true } } },
    });
    return (rows as unknown as ConversationRow[]).map((row) => ({
      ...this.conversationView(row),
      messageCount: row._count?.messages ?? 0,
    }));
  }

  async getConversation(userId: string, conversationId: string) {
    const row = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, userId, deletedAt: null },
      include: {
        tutor: { select: { slug: true } },
        messages: {
          orderBy: { createdAt: 'asc' }, take: 200,
          select: { id: true, role: true, content: true, feedback: true, createdAt: true },
        },
      },
    }) as unknown as (ConversationRow & { messages: unknown[] }) | null;
    if (!row) throw new NotFoundException('Conversation not found');
    return { ...this.conversationView(row), messages: row.messages };
  }

  async deleteConversation(userId: string, conversationId: string) {
    // Owner-only soft delete; a non-owner sees the same 404 as a missing id.
    const { count } = await this.prisma.aiConversation.updateMany({
      where: { id: conversationId, userId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Conversation not found');
    return { deleted: true };
  }

  // ------------------------------------------------------------------- chat

  async chat(userId: string, dto: AiChatDto) {
    const prepared = await this.prepareChat(userId, dto);
    let result: AiChatResult;
    try {
      result = await this.provider.chat(prepared.messages);
    } catch (err) {
      throw this.mapProviderError(err);
    }
    const { reply, feedback } = this.replyAndFeedback(prepared.mode, result.content);
    await this.persistChat(userId, dto, prepared, result, reply, feedback);
    return {
      conversationId: prepared.conversation.id,
      tutorId: prepared.tutor.id,
      reply,
      feedback,
      usage: this.usageView(result, prepared.quota),
    };
  }

  /**
   * Streaming chat as SSE-shaped events for the controller to write:
   * meta -> delta* -> done. Preparation (auth of tutor/scenario, premium
   * gate, quota, conversation resolution) happens before the first event,
   * so those failures can still be plain HTTP errors. Persistence and the
   * AiUsage (quota) row happen exactly once, after the stream completes;
   * a mid-stream provider failure persists nothing and consumes no quota.
   */
  async *streamChat(
    userId: string,
    dto: AiChatDto,
  ): AsyncGenerator<{ event: string; data: unknown }, void, void> {
    const prepared = await this.prepareChat(userId, dto);
    yield {
      event: 'meta',
      data: { conversationId: prepared.conversation.id, tutorId: prepared.tutor.id },
    };

    let result: AiChatResult;
    try {
      if (this.provider.chatStream) {
        const iterator = this.provider.chatStream(prepared.messages);
        let step = await iterator.next();
        while (!step.done) {
          yield { event: 'delta', data: { text: step.value.text } };
          step = await iterator.next();
        }
        result = step.value;
      } else {
        result = await this.provider.chat(prepared.messages);
        yield { event: 'delta', data: { text: result.content } };
      }
    } catch (err) {
      throw this.mapProviderError(err);
    }

    const { reply, feedback } = this.replyAndFeedback(prepared.mode, result.content);
    await this.persistChat(userId, dto, prepared, result, reply, feedback);
    yield {
      event: 'done',
      data: { reply, feedback, usage: this.usageView(result, prepared.quota) },
    };
  }

  // --------------------------------------------------------------- feedback

  async feedback(userId: string, dto: AiFeedbackDto) {
    const tutor = this.requireTutor(dto.tutorId ?? 'english-teacher');
    await this.assertTutorAccess(userId, tutor);
    this.assertConfigured();
    const quota = await this.quota(userId);
    this.assertWithinQuota(quota);

    const mode = dto.mode as Exclude<FeedbackMode, 'chat'>;
    const messages: AiChatMessage[] = [
      {
        role: 'system',
        content: [
          this.tutorPrompt(tutor.id),
          ...(dto.level ? [levelInstruction(dto.level)] : []),
          feedbackModeInstruction(mode),
        ].join('\n\n'),
      },
      { role: 'user', content: dto.text },
    ];

    let result: AiChatResult;
    try {
      result = await this.provider.chat(messages);
    } catch (err) {
      throw this.mapProviderError(err);
    }
    // Contract has no raw-reply field here: on parse failure return a
    // minimal feedback whose summary is the model's raw text (documented
    // in the class comment) rather than inventing corrections/scores.
    const feedback = parseStructuredFeedback(result.content, mode) ?? {
      mode,
      summary: result.content.trim().slice(0, 2000),
      correctedText: null,
      naturalAlternative: null,
      score: null,
      strengths: [],
      issues: [],
      vocabulary: [],
      nextSteps: [],
    };
    await this.prisma.aiUsage.create({
      data: {
        userId, conversationId: null, provider: result.provider, model: result.model,
        feature: mode, inputTokens: result.inputTokens, outputTokens: result.outputTokens,
      },
    });
    this.metrics?.recordAiUsage(mode, result.inputTokens, result.outputTokens);
    return { feedback, usage: this.usageView(result, quota) };
  }

  // ---------------------------------------------------------------- helpers

  private requireTutor(tutorId: string): TutorPersona {
    const tutor = tutorById(tutorId);
    if (!tutor) throw new NotFoundException(`Unknown tutor "${tutorId}"`);
    return tutor;
  }

  private requireScenario(scenarioId: string) {
    const scenario = scenarioById(scenarioId);
    if (!scenario) throw new NotFoundException(`Unknown scenario "${scenarioId}"`);
    return scenario;
  }

  private tutorPrompt(tutorId: string): string {
    const prompt = systemPromptForTutor(tutorId);
    if (!prompt) {
      // Fail closed: never chat without the server-side persona prompt.
      throw new HttpException(
        { code: 'AI_TUTOR_NOT_CONFIGURED', message: `No server-side prompt for tutor "${tutorId}"` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return prompt;
  }

  private async assertTutorAccess(userId: string, tutor: TutorPersona): Promise<void> {
    if (!tutor.premium) return;
    const planId = await this.subscriptions.currentPlanId(userId);
    if (planId !== 'premium') {
      throw new ForbiddenException(`Tutor "${tutor.name}" is a Premium feature`);
    }
  }

  private assertConfigured(): void {
    if (!isAiConfigured()) {
      const err = new AiNotConfiguredError();
      throw new HttpException(
        { code: err.code, message: err.message },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  /**
   * Daily message quota: one AiUsage row per provider call with a
   * chat/feedback feature, counted since UTC midnight.
   * TODO: count in the user's timezone; move the counter to Redis if the
   * per-request COUNT ever shows up in profiles.
   */
  async quota(userId: string): Promise<QuotaInfo> {
    const plan = await this.subscriptions.currentPlanId(userId);
    const limit = planById(plan).limits.aiMessagesPerDay;
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const used = await this.prisma.aiUsage.count({
      where: { userId, feature: { in: MESSAGE_FEATURES }, createdAt: { gte: startOfDay } },
    });
    const resetAt = new Date(startOfDay);
    resetAt.setUTCDate(resetAt.getUTCDate() + 1);
    return {
      plan, limit, used,
      remaining: Math.max(0, limit - used),
      resetAt: resetAt.toISOString(),
    };
  }

  private assertWithinQuota(quota: QuotaInfo): void {
    if (quota.used >= quota.limit) {
      throw new HttpException(
        {
          code: 'AI_QUOTA_EXCEEDED',
          message: `Daily AI message quota reached on the ${quota.plan} plan`,
          details: { quota },
        },
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private usageView(result: AiChatResult, quotaBefore: QuotaInfo) {
    const used = quotaBefore.used + 1;
    return {
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      messagesUsedToday: used,
      quota: { ...quotaBefore, used, remaining: Math.max(0, quotaBefore.limit - used) },
    };
  }

  private replyAndFeedback(
    mode: FeedbackMode,
    content: string,
  ): { reply: string; feedback: StructuredFeedback | null } {
    if (mode === 'chat') return { reply: content, feedback: null };
    const feedback = parseStructuredFeedback(content, mode);
    // Parsed: human-readable reply is the summary. Unparsed: preserve the
    // raw model text as the reply and report feedback as null.
    return { reply: feedback ? feedback.summary : content, feedback };
  }

  private async prepareChat(userId: string, dto: AiChatDto): Promise<PreparedChat> {
    const tutor = this.requireTutor(dto.tutorId);
    if (dto.scenarioId) this.requireScenario(dto.scenarioId);
    await this.assertTutorAccess(userId, tutor);
    this.assertConfigured();
    const quota = await this.quota(userId);
    this.assertWithinQuota(quota);

    const conversation = dto.conversationId
      ? await this.requireOwnedConversation(userId, dto.conversationId, tutor.id)
      : await this.insertConversation(userId, tutor, dto);

    // Effective settings: request wins, then the conversation's stored ones.
    const scenarioId = dto.scenarioId ?? conversation.scenarioId ?? undefined;
    const difficulty: Difficulty = dto.difficulty
      ?? (isDifficulty(conversation.difficulty) ? conversation.difficulty : 'standard');
    const level: CefrLevel | undefined = dto.level ?? conversation.level ?? undefined;
    const mode: FeedbackMode = dto.mode ?? 'chat';

    const systemParts = [this.tutorPrompt(tutor.id)];
    const scenarioPrompt = scenarioId ? systemPromptForScenario(scenarioId) : undefined;
    if (scenarioPrompt) systemParts.push(scenarioPrompt);
    systemParts.push(difficultyInstruction(difficulty));
    if (level) systemParts.push(levelInstruction(level));
    if (mode !== 'chat') systemParts.push(feedbackModeInstruction(mode));

    const history = dto.conversationId
      ? await this.boundedHistory(conversation.id)
      : [];
    const messages: AiChatMessage[] = [
      { role: 'system', content: systemParts.join('\n\n') },
      ...history,
      { role: 'user', content: dto.message },
    ];
    return { tutor, mode, conversation, scenarioId, difficulty, level, quota, messages };
  }

  /** Last 20 messages, further trimmed oldest-first to a char budget. */
  private async boundedHistory(conversationId: string): Promise<AiChatMessage[]> {
    const rows = await this.prisma.aiMessage.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' }, take: HISTORY_LIMIT,
      select: { role: true, content: true },
    });
    const history = rows.reverse().map((m) => ({
      role: m.role as AiChatMessage['role'],
      content: m.content,
    })).filter((m) => m.role === 'user' || m.role === 'assistant');
    let total = history.reduce((sum, m) => sum + m.content.length, 0);
    while (history.length > 0 && total > HISTORY_CHAR_BUDGET) {
      total -= history[0].content.length;
      history.shift();
    }
    return history;
  }

  private async persistChat(
    userId: string,
    dto: AiChatDto,
    prepared: PreparedChat,
    result: AiChatResult,
    reply: string,
    feedback: StructuredFeedback | null,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.aiMessage.createMany({
        data: [
          {
            conversationId: prepared.conversation.id, role: 'user',
            content: dto.message, feedback: Prisma.DbNull,
          },
          {
            conversationId: prepared.conversation.id, role: 'assistant',
            content: reply, tokenCount: result.outputTokens,
            feedback: (feedback ?? Prisma.DbNull) as unknown as Prisma.InputJsonValue,
          },
        ],
      }),
      // Usage-recording hook: quota + cost accounting. costUsd stays 0 until a
      // per-model price table exists (TODO) — tokens are the honest record.
      this.prisma.aiUsage.create({
        data: {
          userId, conversationId: prepared.conversation.id, provider: result.provider,
          model: result.model, feature: prepared.mode,
          inputTokens: result.inputTokens, outputTokens: result.outputTokens,
        },
      }),
      this.prisma.aiConversation.update({
        where: { id: prepared.conversation.id },
        data: {
          updatedAt: new Date(),
          scenarioId: prepared.scenarioId ?? null,
          difficulty: prepared.difficulty,
          level: prepared.level ?? null,
        },
      }),
    ]);
    this.metrics?.recordAiUsage(prepared.mode, result.inputTokens, result.outputTokens);
  }

  private async requireOwnedConversation(
    userId: string,
    conversationId: string,
    tutorSlug: string,
  ): Promise<ConversationRow> {
    const row = await this.prisma.aiConversation.findFirst({
      where: { id: conversationId, userId, deletedAt: null },
      include: { tutor: { select: { slug: true } } },
    }) as unknown as ConversationRow | null;
    if (!row) throw new NotFoundException('Conversation not found');
    if (row.tutor?.slug && row.tutor.slug !== tutorSlug) {
      throw new BadRequestException({
        code: 'CONVERSATION_TUTOR_MISMATCH',
        message: 'tutorId does not match this conversation\'s tutor',
      });
    }
    return row;
  }

  private async insertConversation(
    userId: string,
    tutor: TutorPersona,
    dto: CreateConversationDto,
  ): Promise<ConversationRow> {
    // AiTutor rows mirror TUTORS (seeded); upsert keeps dev DBs self-healing.
    const tutorRow = await this.prisma.aiTutor.upsert({
      where: { slug: tutor.id }, update: {},
      create: {
        slug: tutor.id, name: tutor.name, focus: tutor.focus,
        systemPrompt: systemPromptForTutor(tutor.id) ?? '', minLevel: tutor.minLevel,
        premium: tutor.premium,
      },
    });
    const scenario = dto.scenarioId ? scenarioById(dto.scenarioId) : undefined;
    const row = await this.prisma.aiConversation.create({
      data: {
        userId, tutorId: tutorRow.id,
        title: scenario ? `${scenario.title} practice` : `${tutor.name} chat`,
        scenarioId: dto.scenarioId ?? null,
        difficulty: dto.difficulty ?? 'standard',
        level: dto.level ?? null,
      },
      include: { tutor: { select: { slug: true } } },
    });
    return row as unknown as ConversationRow;
  }

  private conversationView(row: ConversationRow) {
    return {
      id: row.id,
      // Contract tutorId is the persona slug, not the AiTutor row id.
      tutorId: row.tutor?.slug ?? row.tutorId,
      title: row.title,
      scenarioId: row.scenarioId ?? null,
      difficulty: row.difficulty ?? 'standard',
      level: row.level ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private mapProviderError(err: unknown): unknown {
    if (err instanceof AiNotConfiguredError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (err instanceof AiRateLimitError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (err instanceof AiTimeoutError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.GATEWAY_TIMEOUT);
    }
    if (err instanceof AiUpstreamError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.BAD_GATEWAY);
    }
    return err;
  }
}

interface ConversationRow {
  id: string;
  userId: string;
  tutorId: string;
  title: string;
  scenarioId: string | null;
  difficulty: string;
  level: CefrLevel | null;
  createdAt: Date;
  updatedAt: Date;
  tutor?: { slug: string };
  _count?: { messages: number };
}

interface PreparedChat {
  tutor: TutorPersona;
  mode: FeedbackMode;
  conversation: ConversationRow;
  scenarioId?: string;
  difficulty: Difficulty;
  level?: CefrLevel;
  quota: QuotaInfo;
  messages: AiChatMessage[];
}

const structuredFeedbackSchema = z.object({
  summary: z.string().min(1),
  correctedText: z.string().nullable().catch(null).default(null),
  naturalAlternative: z.string().nullable().catch(null).default(null),
  score: z.number().nullable().catch(null).default(null),
  strengths: z.array(z.string()).catch([]).default([]),
  issues: z.array(z.object({
    type: z.string().catch('grammar').default('grammar'),
    original: z.string().nullable().catch(null).default(null),
    suggestion: z.string().catch('').default(''),
    explanation: z.string().catch('').default(''),
  })).catch([]).default([]),
  vocabulary: z.array(z.object({
    word: z.string().catch('').default(''),
    meaning: z.string().catch('').default(''),
    example: z.string().catch('').default(''),
  })).catch([]).default([]),
  nextSteps: z.array(z.string()).catch([]).default([]),
});

/**
 * Parse model output into StructuredFeedback. Tolerates markdown fences
 * and surrounding prose by extracting the outermost JSON object; returns
 * null when there is no usable JSON (caller preserves the raw reply).
 */
export function parseStructuredFeedback(
  raw: string,
  mode: Exclude<FeedbackMode, 'chat'>,
): StructuredFeedback | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  const result = structuredFeedbackSchema.safeParse(parsed);
  if (!result.success) return null;
  const data = result.data;
  return {
    mode,
    summary: data.summary,
    correctedText: data.correctedText,
    naturalAlternative: data.naturalAlternative,
    score: data.score === null ? null : Math.max(0, Math.min(100, Math.round(data.score))),
    strengths: data.strengths,
    issues: data.issues,
    vocabulary: data.vocabulary.filter((v) => v.word),
    nextSteps: data.nextSteps,
  };
}
