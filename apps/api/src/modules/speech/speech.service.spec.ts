/**
 * PrismaService is mocked so the suite runs without a generated Prisma
 * client or a database (prisma generate cannot download engines here).
 */
jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));

import { resetEnvCacheForTests } from '../../common/config/env';
import { SpeechService } from './speech.service';

const savedEnv = { ...process.env };

function setEnv(speechConfigured: boolean) {
  process.env.DATABASE_URL = 'postgresql://localhost:5432/lingora_test';
  process.env.JWT_ACCESS_SECRET = 'x'.repeat(40);
  process.env.JWT_REFRESH_SECRET = 'y'.repeat(40);
  if (speechConfigured) {
    process.env.STT_API_KEY = 'test';
    process.env.STT_BASE_URL = 'https://provider.example/v1';
    process.env.STT_MODEL = 'test-stt';
    process.env.TTS_API_KEY = 'test';
    process.env.TTS_BASE_URL = 'https://provider.example/v1';
    process.env.TTS_MODEL = 'test-tts';
  } else {
    for (const key of ['STT_API_KEY', 'STT_BASE_URL', 'STT_MODEL',
      'TTS_API_KEY', 'TTS_BASE_URL', 'TTS_MODEL']) delete process.env[key];
  }
  resetEnvCacheForTests();
}

afterAll(() => { process.env = savedEnv; resetEnvCacheForTests(); });

function mockPrisma() {
  return {
    speechAttempt: { create: jest.fn().mockResolvedValue({}) },
    aiUsage: {
      create: jest.fn().mockResolvedValue({}),
      aggregate: jest.fn().mockResolvedValue({ _sum: { durationMs: 0 } }),
    },
  };
}

function mockProvider() {
  return {
    name: 'mock',
    transcribe: jest.fn().mockResolvedValue({
      transcript: 'I want a coffee', language: 'en', durationMs: 3000,
      provider: 'mock', model: 'test-stt',
    }),
    synthesize: jest.fn().mockResolvedValue({
      audio: Buffer.from('fake-audio-bytes'), mimeType: 'audio/mpeg',
      provider: 'mock', model: 'test-tts',
    }),
  };
}

function makeService(provider = mockProvider(), prisma = mockPrisma()) {
  const subscriptions = { currentPlanId: jest.fn().mockResolvedValue('free') };
  const service = new SpeechService(
    provider as never, prisma as never, subscriptions as never,
  );
  return { service, provider, prisma };
}

const audioFile = (overrides: Record<string, unknown> = {}) => ({
  buffer: Buffer.from('audio'), mimetype: 'audio/webm', size: 5,
  originalname: 'recording.webm', ...overrides,
});

describe('SpeechService.assess', () => {
  beforeEach(() => setEnv(false));

  it('scores purely and persists a SpeechAttempt (no provider needed)', async () => {
    const { service, prisma } = makeService();
    const res = await service.assess('user-1', {
      transcript: 'I want coffee', targetText: 'I want a coffee', durationMs: 2000,
    });
    expect(res.matchedWords).toEqual(['i', 'want', 'coffee']);
    expect(res.missingWords).toEqual(['a']);
    expect(res.wordsPerMinute).toBe(90);
    expect(prisma.speechAttempt.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ userId: 'user-1', durationMs: 2000 }),
    }));
  });
});

describe('SpeechService unconfigured (honest 503)', () => {
  beforeEach(() => setEnv(false));

  it('transcribe returns 503 SPEECH_NOT_CONFIGURED, provider untouched', async () => {
    const { service, provider } = makeService();
    const err = await service.transcribe('user-1', audioFile(), {})
      .catch((e) => e);
    expect(err.getStatus()).toBe(503);
    expect(err.getResponse()).toMatchObject({ code: 'SPEECH_NOT_CONFIGURED' });
    expect(provider.transcribe).not.toHaveBeenCalled();
  });

  it('synthesize returns 503 SPEECH_NOT_CONFIGURED', async () => {
    const { service, provider } = makeService();
    const err = await service.synthesize('user-1', { text: 'hello' })
      .catch((e) => e);
    expect(err.getStatus()).toBe(503);
    expect(err.getResponse()).toMatchObject({ code: 'SPEECH_NOT_CONFIGURED' });
    expect(provider.synthesize).not.toHaveBeenCalled();
  });
});

describe('SpeechService transcribe/synthesize configured', () => {
  beforeEach(() => setEnv(true));

  it('transcribe with targetText returns assessment and persists attempt + usage', async () => {
    const { service, prisma } = makeService();
    const res = await service.transcribe('user-1', audioFile(), {
      targetText: 'I want a coffee', language: 'en', durationMs: 3000,
    });
    expect(res.transcript).toBe('I want a coffee');
    expect(res.language).toBe('en');
    expect(res.durationMs).toBe(3000);
    expect(res.assessment?.wordAccuracy).toBe(100);
    expect(prisma.speechAttempt.create).toHaveBeenCalledTimes(1);
    expect(prisma.aiUsage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ feature: 'stt', durationMs: 3000 }),
    }));
  });

  it('transcribe without targetText returns assessment null', async () => {
    const { service, prisma } = makeService();
    const res = await service.transcribe('user-1', audioFile(), {});
    expect(res.assessment).toBeNull();
    expect(prisma.speechAttempt.create).not.toHaveBeenCalled();
  });

  it('rejects unsupported mime type and oversize files before provider call', async () => {
    const { service, provider } = makeService();
    const badMime = await service.transcribe(
      'user-1', audioFile({ mimetype: 'application/pdf' }), {},
    ).catch((e) => e);
    expect(badMime.getStatus()).toBe(400);
    expect(badMime.getResponse()).toMatchObject({ code: 'UNSUPPORTED_AUDIO_TYPE' });

    const tooLarge = await service.transcribe(
      'user-1', audioFile({ size: 11 * 1024 * 1024 }), {},
    ).catch((e) => e);
    expect(tooLarge.getStatus()).toBe(413);
    expect(tooLarge.getResponse()).toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(provider.transcribe).not.toHaveBeenCalled();
  });

  it('voice quota: 403 when known duration exceeds aiVoiceMinutesPerDay', async () => {
    const prisma = mockPrisma();
    // Free plan: 5 voice minutes/day; already used 4.5 minutes today.
    prisma.aiUsage.aggregate.mockResolvedValue({ _sum: { durationMs: 270_000 } });
    const { service, provider } = makeService(mockProvider(), prisma);
    const err = await service.transcribe('user-1', audioFile(), {
      durationMs: 60_000,
    }).catch((e) => e);
    expect(err.getStatus()).toBe(403);
    expect(err.getResponse()).toMatchObject({ code: 'VOICE_QUOTA_EXCEEDED' });
    expect(provider.transcribe).not.toHaveBeenCalled();
  });

  it('synthesize returns base64 audio and records tts usage', async () => {
    const { service, prisma } = makeService();
    const res = await service.synthesize('user-1', { text: 'Hello there' });
    expect(res.mimeType).toBe('audio/mpeg');
    expect(Buffer.from(res.audioBase64, 'base64').toString()).toBe('fake-audio-bytes');
    expect(prisma.aiUsage.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ feature: 'tts' }),
    }));
  });
});
