/**
 * PrismaService is mocked so the suite runs without a generated Prisma
 * client or a database (prisma generate cannot download engines here).
 */
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

import { HttpException } from '@nestjs/common';
import { resetEnvCacheForTests } from '../../common/config/env';
import { AiGatewayService, parseStructuredFeedback } from './ai-gateway.service';
import {
  AiNotConfiguredError, AiRateLimitError, AiTimeoutError, AiUpstreamError,
} from './ai-provider.interface';
import { OpenAiCompatibleAdapter } from './openai-compatible.adapter';

const savedEnv = { ...process.env };

function setEnv(aiConfigured: boolean) {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/lingora_test';
  process.env.JWT_ACCESS_SECRET = 'x'.repeat(40);
  process.env.JWT_REFRESH_SECRET = 'y'.repeat(40);
  if (aiConfigured) {
    process.env.AI_API_KEY = 'test';
    process.env.AI_BASE_URL = 'https://provider.example/v1';
    process.env.AI_MODEL = 'test-model';
  } else {
    delete process.env.AI_API_KEY;
    delete process.env.AI_BASE_URL;
    delete process.env.AI_MODEL;
  }
  delete process.env.STT_API_KEY;
  delete process.env.STT_BASE_URL;
  delete process.env.STT_MODEL;
  delete process.env.TTS_API_KEY;
  delete process.env.TTS_BASE_URL;
  delete process.env.TTS_MODEL;
  resetEnvCacheForTests();
}

afterAll(() => { process.env = savedEnv; resetEnvCacheForTests(); });

const conversationRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'conv-1', userId: 'user-1', tutorId: 'tutor-row-1',
  title: 'Travel practice', scenarioId: 'travel', difficulty: 'easy',
  level: 'A2', createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
  tutor: { slug: 'conversation-partner' },
  ...overrides,
});

function mockPrisma() {
  return {
    aiUsage: {
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn().mockResolvedValue({}),
    },
    aiConversation: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation(async () => conversationRow()),
      update: jest.fn().mockResolvedValue({}),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    aiTutor: { upsert: jest.fn().mockResolvedValue({ id: 'tutor-row-1' }) },
    aiMessage: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn().mockResolvedValue({ count: 2 }),
    },
    $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops as Promise<unknown>[])),
  };
}

const providerResult = (content: string) => ({
  content, provider: 'mock', model: 'test-model', inputTokens: 10, outputTokens: 5,
});

function mockProvider(content = 'Hello!') {
  return {
    name: 'mock',
    chat: jest.fn().mockResolvedValue(providerResult(content)),
    chatStream: jest.fn(),
  };
}

function makeService(provider = mockProvider(), prisma = mockPrisma(), plan = 'free') {
  const subscriptions = { currentPlanId: jest.fn().mockResolvedValue(plan) };
  const service = new AiGatewayService(
    provider as never, prisma as never, subscriptions as never,
  );
  return { service, provider, prisma, subscriptions };
}

describe('OpenAiCompatibleAdapter configuration', () => {
  it('throws AiNotConfiguredError (no fake reply) when AI env is missing', async () => {
    setEnv(false);
    const adapter = new OpenAiCompatibleAdapter();
    await expect(adapter.chat([{ role: 'user', content: 'hi' }]))
      .rejects.toBeInstanceOf(AiNotConfiguredError);
  });
});

describe('AiGatewayService status + scenarios', () => {
  beforeEach(() => setEnv(true));

  it('status reports configured flags and quota shape', async () => {
    const { service } = makeService();
    const status = await service.status('user-1');
    expect(status.configured).toBe(true);
    expect(status.features).toEqual({ chat: true, feedback: true, stt: false, tts: false });
    expect(status.quota).toMatchObject({ plan: 'free', limit: 20, used: 0, remaining: 20 });
    expect(status.quota.resetAt).toMatch(/T00:00:00\.000Z$/);
  });

  it('status is honest when AI is unconfigured', async () => {
    setEnv(false);
    const { service } = makeService();
    const status = await service.status('user-1');
    expect(status.configured).toBe(false);
    expect(status.features.chat).toBe(false);
  });

  it('scenarios expose public metadata only (no prompt leak)', () => {
    const { service } = makeService();
    const scenarios = service.listScenarios();
    expect(scenarios).toHaveLength(6);
    for (const s of scenarios) {
      expect(Object.keys(s).sort()).toEqual(['description', 'id', 'minLevel', 'title']);
    }
  });
});

describe('AiGatewayService chat', () => {
  beforeEach(() => setEnv(true));

  it('plain chat: reply, feedback null, quota in usage, persisted once', async () => {
    const { service, provider, prisma } = makeService(mockProvider('Welcome aboard!'));
    const res = await service.chat('user-1', {
      tutorId: 'conversation-partner', message: 'Hi, I am travelling',
      scenarioId: 'travel', difficulty: 'easy', level: 'A2',
    });
    expect(res.reply).toBe('Welcome aboard!');
    expect(res.feedback).toBeNull();
    expect(res.conversationId).toBe('conv-1');
    expect(res.usage).toMatchObject({
      inputTokens: 10, outputTokens: 5, messagesUsedToday: 1,
      quota: { plan: 'free', limit: 20, used: 1, remaining: 19 },
    });
    // Scenario + difficulty + level are composed into the system prompt.
    const system = provider.chat.mock.calls[0][0][0].content as string;
    expect(system).toContain('travel');
    expect(system).toContain('Difficulty: easy');
    expect(system).toContain('CEFR level is A2');
    expect(prisma.aiMessage.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.aiUsage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ feature: 'chat' }),
    }));
  });

  it('structured feedback mode: fenced JSON parsed, stored on assistant message', async () => {
    const json = JSON.stringify({
      summary: 'Good try; watch past tense.',
      correctedText: 'I went to school yesterday.',
      naturalAlternative: null, score: 72,
      strengths: ['clear meaning'],
      issues: [{
        type: 'grammar', original: 'I go yesterday',
        suggestion: 'I went yesterday', explanation: 'Use past tense with yesterday.',
      }],
      vocabulary: [{ word: 'yesterday', meaning: 'the day before today', example: 'I saw her yesterday.' }],
      nextSteps: ['Practise past simple'],
    });
    const { service, prisma } = makeService(mockProvider('```json\n' + json + '\n```'));
    const res = await service.chat('user-1', {
      tutorId: 'grammar-expert', message: 'I go to school yesterday',
      mode: 'grammar-correction', level: 'A2',
    });
    expect(res.reply).toBe('Good try; watch past tense.');
    expect(res.feedback).toMatchObject({
      mode: 'grammar-correction', score: 72,
      correctedText: 'I went to school yesterday.',
    });
    expect(res.feedback?.issues[0].type).toBe('grammar');
    const createManyArg = prisma.aiMessage.createMany.mock.calls[0][0];
    expect(createManyArg.data[1].feedback).toMatchObject({ mode: 'grammar-correction' });
    expect(prisma.aiUsage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ feature: 'grammar-correction' }),
    }));
  });

  it('structured feedback parse failure: feedback null, raw reply preserved', async () => {
    const { service } = makeService(mockProvider('Sorry, here is plain text feedback.'));
    const res = await service.chat('user-1', {
      tutorId: 'grammar-expert', message: 'I go yesterday', mode: 'grammar-correction',
    });
    expect(res.feedback).toBeNull();
    expect(res.reply).toBe('Sorry, here is plain text feedback.');
  });

  it('feedback endpoint: parse failure synthesises minimal feedback, quota counted', async () => {
    const { service, prisma } = makeService(mockProvider('Plain spoken feedback.'));
    const res = await service.feedback('user-1', {
      mode: 'naturalness', text: 'I am very much happy', level: 'B1',
    });
    expect(res.feedback).toMatchObject({
      mode: 'naturalness', summary: 'Plain spoken feedback.',
      correctedText: null, score: null, issues: [],
    });
    expect(res.usage.quota.used).toBe(1);
    expect(prisma.aiUsage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ feature: 'naturalness', conversationId: null }),
    }));
  });

  it('quota exceeded: 403 AI_QUOTA_EXCEEDED and provider never called', async () => {
    const prisma = mockPrisma();
    prisma.aiUsage.count.mockResolvedValue(20);
    const { service, provider } = makeService(mockProvider(), prisma);
    const err = await service.chat('user-1', {
      tutorId: 'english-teacher', message: 'hi',
    }).catch((e) => e);
    expect(err).toBeInstanceOf(HttpException);
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toMatchObject({ code: 'AI_QUOTA_EXCEEDED' });
    expect(provider.chat).not.toHaveBeenCalled();
  });

  it('premium tutor is gated for free plan', async () => {
    const { service, provider } = makeService();
    await expect(service.chat('user-1', {
      tutorId: 'pronunciation-coach', message: 'hi',
    })).rejects.toMatchObject({ status: 403 });
    expect(provider.chat).not.toHaveBeenCalled();
  });

  it('unconfigured AI: honest 503 AI_NOT_CONFIGURED, no conversation created', async () => {
    setEnv(false);
    const { service, provider, prisma } = makeService();
    const err = await service.chat('user-1', {
      tutorId: 'english-teacher', message: 'hi',
    }).catch((e) => e);
    expect(err.getStatus()).toBe(503);
    expect(err.getResponse()).toMatchObject({ code: 'AI_NOT_CONFIGURED' });
    expect(provider.chat).not.toHaveBeenCalled();
    expect(prisma.aiConversation.create).not.toHaveBeenCalled();
  });
});

describe('AiGatewayService conversations', () => {
  beforeEach(() => setEnv(true));

  it('create returns contract shape with tutor slug', async () => {
    const { service } = makeService();
    const created = await service.createConversation('user-1', {
      tutorId: 'conversation-partner', scenarioId: 'travel',
      difficulty: 'easy', level: 'A2',
    });
    expect(created).toMatchObject({
      id: 'conv-1', tutorId: 'conversation-partner', title: 'Travel practice',
      scenarioId: 'travel', difficulty: 'easy', level: 'A2',
    });
  });

  it('create with unknown scenario is 404', async () => {
    const { service } = makeService();
    await expect(service.createConversation('user-1', {
      tutorId: 'english-teacher', scenarioId: 'moon-base',
    })).rejects.toMatchObject({ status: 404 });
  });

  it('list includes messageCount; get is owner-scoped; delete soft-deletes', async () => {
    const prisma = mockPrisma();
    prisma.aiConversation.findMany.mockResolvedValue([
      { ...conversationRow(), _count: { messages: 4 } },
    ]);
    const { service } = makeService(mockProvider(), prisma);
    const list = await service.listConversations('user-1', 'conversation-partner');
    expect(list[0]).toMatchObject({ tutorId: 'conversation-partner', messageCount: 4 });
    expect(prisma.aiConversation.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tutor: { slug: 'conversation-partner' } }),
    }));

    // Non-owner / missing conversation: same 404, nothing leaked.
    prisma.aiConversation.findFirst.mockResolvedValue(null);
    await expect(service.getConversation('other-user', 'conv-1'))
      .rejects.toMatchObject({ status: 404 });

    prisma.aiConversation.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.deleteConversation('other-user', 'conv-1'))
      .rejects.toMatchObject({ status: 404 });
    prisma.aiConversation.updateMany.mockResolvedValue({ count: 1 });
    await expect(service.deleteConversation('user-1', 'conv-1'))
      .resolves.toEqual({ deleted: true });
    expect(prisma.aiConversation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'conv-1', userId: 'user-1', deletedAt: null },
    }));
  });

  it('get returns messages with feedback field', async () => {
    const prisma = mockPrisma();
    prisma.aiConversation.findFirst.mockResolvedValue({
      ...conversationRow(),
      messages: [{
        id: 'm1', role: 'assistant', content: 'Hi', feedback: null,
        createdAt: new Date(),
      }],
    });
    const { service } = makeService(mockProvider(), prisma);
    const res = await service.getConversation('user-1', 'conv-1');
    expect(res.messages).toHaveLength(1);
    expect(res.tutorId).toBe('conversation-partner');
  });
});

describe('AiGatewayService streaming', () => {
  beforeEach(() => setEnv(true));

  it('emits meta/delta/done and persists + counts quota exactly once', async () => {
    const provider = mockProvider();
    provider.chatStream = jest.fn(async function* () {
      yield { text: 'Hel' };
      yield { text: 'lo!' };
      return providerResult('Hello!');
    });
    const { service, prisma } = makeService(provider);
    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    for await (const e of service.streamChat('user-1', {
      tutorId: 'conversation-partner', message: 'hi',
    })) events.push(e as { event: string; data: Record<string, unknown> });
    expect(events.map((e) => e.event)).toEqual(['meta', 'delta', 'delta', 'done']);
    expect(events[0].data).toEqual({ conversationId: 'conv-1', tutorId: 'conversation-partner' });
    expect(events[3].data).toMatchObject({ reply: 'Hello!', feedback: null });
    expect((events[3].data.usage as { quota: { used: number } }).quota.used).toBe(1);
    expect(prisma.aiMessage.createMany).toHaveBeenCalledTimes(1);
    expect(prisma.aiUsage.create).toHaveBeenCalledTimes(1);
  });

  it('mid-stream provider failure persists nothing and consumes no quota', async () => {
    const provider = mockProvider();
    provider.chatStream = jest.fn(async function* () {
      yield { text: 'partial' };
      throw new AiUpstreamError('boom');
    });
    const { service, prisma } = makeService(provider);
    const events: string[] = [];
    await expect(async () => {
      for await (const e of service.streamChat('user-1', {
        tutorId: 'conversation-partner', message: 'hi',
      })) events.push(e.event);
    }).rejects.toMatchObject({ status: 502 });
    expect(events).toEqual(['meta', 'delta']);
    expect(prisma.aiMessage.createMany).not.toHaveBeenCalled();
    expect(prisma.aiUsage.create).not.toHaveBeenCalled();
  });
});

describe('parseStructuredFeedback', () => {
  it('extracts JSON from prose and clamps score', () => {
    const fb = parseStructuredFeedback(
      'Here you go: {"summary":"ok","score":140} hope that helps',
      'writing-analysis',
    );
    expect(fb).toMatchObject({ mode: 'writing-analysis', summary: 'ok', score: 100 });
    expect(fb?.issues).toEqual([]);
  });
  it('returns null for non-JSON', () => {
    expect(parseStructuredFeedback('no json here', 'vocabulary')).toBeNull();
  });
});

describe('OpenAiCompatibleAdapter retries + streaming', () => {
  const realFetch = global.fetch;
  beforeEach(() => setEnv(true));
  afterEach(() => { global.fetch = realFetch; });

  const okJson = () => new Response(JSON.stringify({
    choices: [{ message: { content: 'hi there' } }],
    usage: { prompt_tokens: 3, completion_tokens: 2 },
    model: 'test-model',
  }), { status: 200, headers: { 'content-type': 'application/json' } });

  it('retries on 429 then succeeds', async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(okJson()) as never;
    const adapter = new OpenAiCompatibleAdapter();
    const res = await adapter.chat([{ role: 'user', content: 'hi' }]);
    expect(res.content).toBe('hi there');
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry on 400', async () => {
    global.fetch = jest.fn()
      .mockResolvedValue(new Response('bad request', { status: 400 })) as never;
    const adapter = new OpenAiCompatibleAdapter();
    await expect(adapter.chat([{ role: 'user', content: 'hi' }]))
      .rejects.toBeInstanceOf(AiUpstreamError);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('429 after all retries maps to AiRateLimitError', async () => {
    global.fetch = jest.fn()
      .mockResolvedValue(new Response('slow down', { status: 429 })) as never;
    const adapter = new OpenAiCompatibleAdapter();
    await expect(adapter.chat([{ role: 'user', content: 'hi' }]))
      .rejects.toBeInstanceOf(AiRateLimitError);
    expect(global.fetch).toHaveBeenCalledTimes(3); // 1 + 2 retries
  });

  it('timeout maps to AiTimeoutError without retry', async () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    global.fetch = jest.fn().mockRejectedValue(abort) as never;
    const adapter = new OpenAiCompatibleAdapter();
    await expect(adapter.chat([{ role: 'user', content: 'hi' }]))
      .rejects.toBeInstanceOf(AiTimeoutError);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('chatStream parses SSE deltas and final usage', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"Hel"}}]}',
      'data: {"choices":[{"delta":{"content":"lo"}}]}',
      'data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":2},"model":"test-model"}',
      'data: [DONE]',
      '',
    ].join('\n');
    global.fetch = jest.fn().mockResolvedValue(new Response(sse, {
      status: 200, headers: { 'content-type': 'text/event-stream' },
    })) as never;
    const adapter = new OpenAiCompatibleAdapter();
    const deltas: string[] = [];
    const iterator = adapter.chatStream([{ role: 'user', content: 'hi' }]);
    let step = await iterator.next();
    while (!step.done) {
      deltas.push(step.value.text);
      step = await iterator.next();
    }
    expect(deltas).toEqual(['Hel', 'lo']);
    expect(step.value).toMatchObject({
      content: 'Hello', inputTokens: 7, outputTokens: 2,
    });
  });

  it('chatStream falls back to a single delta when provider returns JSON', async () => {
    global.fetch = jest.fn().mockResolvedValue(okJson()) as never;
    const adapter = new OpenAiCompatibleAdapter();
    const deltas: string[] = [];
    const iterator = adapter.chatStream([{ role: 'user', content: 'hi' }]);
    let step = await iterator.next();
    while (!step.done) {
      deltas.push(step.value.text);
      step = await iterator.next();
    }
    expect(deltas).toEqual(['hi there']);
    expect(step.value.content).toBe('hi there');
  });
});
