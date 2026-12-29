/**
 * aiApi error mapping: 503 AI_NOT_CONFIGURED, 403 quota vs premium, offline.
 * The shared api client is mocked; mapping itself is pure.
 */
jest.mock('../../../lib/api', () => {
  class ApiError extends Error {
    kind: string;
    status?: number;
    body?: unknown;
    constructor(kind: string, message: string, status?: number, body?: unknown) {
      super(message);
      this.name = 'ApiError';
      this.kind = kind;
      this.status = status;
      this.body = body;
    }
  }
  return {
    ApiError,
    api: {
      get: jest.fn(),
      post: jest.fn(),
      delete: jest.fn(),
    },
    unwrapList: (payload: unknown) => {
      if (Array.isArray(payload)) return payload;
      const root = payload as Record<string, unknown> | null;
      if (root && Array.isArray(root.data)) return root.data;
      return [];
    },
  };
});

import { ApiError, api } from '../../../lib/api';
import {
  AiApiError, errorCode, fetchAiStatus, mapAiError, sendChat,
} from '../aiApi';
import { shapeFeedback } from '../feedback';
import { LOCAL_SCENARIOS } from '../scenarios';

const mockApi = api as unknown as {
  get: jest.Mock; post: jest.Mock; delete: jest.Mock;
};

beforeEach(() => {
  mockApi.get.mockReset();
  mockApi.post.mockReset();
  mockApi.delete.mockReset();
});

describe('mapAiError', () => {
  it('maps 503 AI_NOT_CONFIGURED to not-configured', () => {
    const err = mapAiError(
      new ApiError('http', 'AI is not configured', 503, { code: 'AI_NOT_CONFIGURED' }),
    );
    expect(err).toBeInstanceOf(AiApiError);
    expect(err.kind).toBe('not-configured');
    expect(err.code).toBe('AI_NOT_CONFIGURED');
  });

  it('maps bare 503 to not-configured', () => {
    expect(mapAiError(new ApiError('http', 'Service unavailable', 503)).kind)
      .toBe('not-configured');
  });

  it('distinguishes 403 quota from 403 premium by code/message', () => {
    expect(
      mapAiError(new ApiError('http', 'Daily quota exceeded', 403, { code: 'AI_QUOTA_EXCEEDED' })).kind,
    ).toBe('quota');
    expect(
      mapAiError(new ApiError('http', 'Premium plan required', 403, { code: 'PREMIUM_REQUIRED' })).kind,
    ).toBe('premium');
    expect(mapAiError(new ApiError('http', 'Forbidden', 403)).kind).toBe('premium');
    expect(mapAiError(new ApiError('http', 'Too many requests', 429)).kind).toBe('quota');
  });

  it('maps network/timeout to offline and 401 to auth', () => {
    expect(mapAiError(new ApiError('network', 'Network request failed')).kind).toBe('offline');
    expect(mapAiError(new ApiError('timeout', 'timed out')).kind).toBe('offline');
    expect(mapAiError(new ApiError('http', 'Unauthorized', 401)).kind).toBe('auth');
    expect(mapAiError(new ApiError('http', 'Bad request', 400)).kind).toBe('http');
  });

  it('extracts error codes from nested payloads', () => {
    expect(errorCode({ code: 'X' })).toBe('X');
    expect(errorCode({ error: { code: 'Y' } })).toBe('Y');
    expect(errorCode({ data: { code: 'Z' } })).toBe('Z');
    expect(errorCode(null)).toBeUndefined();
  });
});

describe('aiApi calls', () => {
  it('fetchAiStatus returns the contract shape', async () => {
    mockApi.get.mockResolvedValue({
      configured: true,
      features: { chat: true, feedback: true, stt: false, tts: false },
      quota: { plan: 'free', limit: 20, used: 3, remaining: 17, resetAt: '2026-12-30T00:00:00Z' },
    });
    const status = await fetchAiStatus();
    expect(mockApi.get).toHaveBeenCalledWith('/ai/status');
    expect(status.quota.remaining).toBe(17);
    expect(status.features.stt).toBe(false);
  });

  it('sendChat posts the contract body and surfaces typed errors', async () => {
    mockApi.post.mockResolvedValue({
      conversationId: 'c1', tutorId: 'english-teacher', reply: 'Hello!',
      feedback: null,
      usage: { messagesUsedToday: 1, quota: { plan: 'free', limit: 20, used: 1, remaining: 19, resetAt: 'x' } },
    });
    const res = await sendChat({ tutorId: 'english-teacher', message: 'Hi', mode: 'chat' });
    expect(res.reply).toBe('Hello!');
    expect(mockApi.post.mock.calls[0][0]).toBe('/ai/chat');

    mockApi.post.mockRejectedValue(
      new ApiError('http', 'not configured', 503, { code: 'AI_NOT_CONFIGURED' }),
    );
    await expect(sendChat({ tutorId: 'english-teacher', message: 'Hi' }))
      .rejects.toMatchObject({ kind: 'not-configured' });
  });

  it('local scenario fallback carries exactly the 6 contract ids', () => {
    expect(LOCAL_SCENARIOS.map((s) => s.id)).toEqual([
      'travel', 'job-interview', 'restaurant', 'doctor', 'shopping', 'small-talk',
    ]);
    for (const s of LOCAL_SCENARIOS) {
      expect(s.titleFa.length).toBeGreaterThan(0);
      expect(s.descriptionFa.length).toBeGreaterThan(0);
    }
  });
});

describe('shapeFeedback', () => {
  it('shapes a full feedback payload and clamps the score', () => {
    const sections = shapeFeedback({
      mode: 'grammar-correction',
      summary: ' Good effort. ',
      correctedText: 'I went to school yesterday.',
      naturalAlternative: 'I went to school yesterday morning.',
      score: 140,
      strengths: ['Clear meaning', ''],
      issues: [
        { type: 'tense', original: 'I go yesterday', suggestion: 'I went yesterday', explanation: 'Past time needs past tense.' },
        { type: '', original: '', suggestion: '', explanation: '' },
      ],
      vocabulary: [
        { word: 'yesterday', meaning: 'the day before today', example: 'I saw her yesterday.' },
        { word: '', meaning: 'x', example: 'y' },
      ],
      nextSteps: ['Practice past simple'],
    });
    expect(sections.hasContent).toBe(true);
    expect(sections.summary).toBe('Good effort.');
    expect(sections.score).toBe(100);
    expect(sections.strengths).toEqual(['Clear meaning']);
    expect(sections.issues).toHaveLength(1);
    expect(sections.vocabulary).toHaveLength(1);
    expect(sections.nextSteps).toEqual(['Practice past simple']);
  });

  it('degrades to empty sections for null/partial payloads', () => {
    expect(shapeFeedback(null).hasContent).toBe(false);
    expect(shapeFeedback(undefined).score).toBeNull();
    const partial = shapeFeedback({
      mode: 'chat', summary: '', correctedText: null, naturalAlternative: null,
      score: null, strengths: [], issues: [], vocabulary: [], nextSteps: [],
    });
    expect(partial.hasContent).toBe(false);
  });
});
