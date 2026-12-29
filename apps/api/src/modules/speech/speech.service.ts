import { HttpException, HttpStatus, Inject, Injectable, Optional } from '@nestjs/common';
import { z } from 'zod';
import { assessSpeech, planById, type SpeechAssessment } from '@lingora/shared';
import { isSttConfigured, isTtsConfigured } from '../../common/config/env';
import { MetricsService } from '../../common/observability/metrics.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SubscriptionsService } from '../subscriptions/subscriptions.service';
import {
  SPEECH_PROVIDER, SpeechNotConfiguredError, SpeechRateLimitError,
  SpeechTimeoutError, SpeechUpstreamError, type SpeechProvider,
  type UploadedAudioFile,
} from './speech-provider.interface';

export const speechAssessSchema = z.object({
  transcript: z.string().max(4000),
  targetText: z.string().min(1).max(2000),
  durationMs: z.number().int().positive().max(600_000).optional(),
  wordTimings: z.array(z.object({
    word: z.string().min(1),
    startMs: z.number().min(0),
    endMs: z.number().min(0),
  })).max(500).optional(),
});
export type SpeechAssessDto = z.infer<typeof speechAssessSchema>;

export const speechSynthesizeSchema = z.object({
  text: z.string().min(1).max(1000),
  voice: z.string().min(1).max(64).optional(),
  speed: z.number().min(0.25).max(4).optional(),
});
export type SpeechSynthesizeDto = z.infer<typeof speechSynthesizeSchema>;

export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;
export const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave',
  'audio/webm', 'audio/ogg', 'audio/m4a', 'audio/x-m4a', 'audio/mp4',
  'audio/aac', 'audio/flac', 'audio/x-flac', 'audio/3gpp', 'audio/amr',
]);

/**
 * Speech features. /assess is pure shared scoring (always available, e.g.
 * for on-device STT transcripts). /transcribe and /synthesize need a
 * server provider and return an honest 503 SPEECH_NOT_CONFIGURED when
 * STT/TTS env is missing — never a fake transcript or silent audio.
 * Voice quota: aiVoiceMinutesPerDay, enforced on transcribe when the
 * audio duration is known, summed from today's AiUsage stt rows.
 */
@Injectable()
export class SpeechService {
  constructor(
    @Inject(SPEECH_PROVIDER) private readonly provider: SpeechProvider,
    private readonly prisma: PrismaService,
    private readonly subscriptions: SubscriptionsService,
    @Optional() private readonly metrics?: MetricsService,
  ) {}

  async assess(userId: string, dto: SpeechAssessDto): Promise<SpeechAssessment> {
    const assessment = assessSpeech(dto);
    await this.persistAttempt(userId, dto.targetText, dto.transcript, assessment, dto.durationMs);
    return assessment;
  }

  async transcribe(
    userId: string,
    file: UploadedAudioFile | undefined,
    fields: { targetText?: string; language?: string; durationMs?: number },
  ) {
    if (!file || !file.buffer?.length) {
      throw new HttpException(
        { code: 'AUDIO_REQUIRED', message: 'Multipart field "audio" with an audio file is required' },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (file.size > MAX_AUDIO_BYTES || file.buffer.length > MAX_AUDIO_BYTES) {
      throw new HttpException(
        { code: 'FILE_TOO_LARGE', message: 'Audio file exceeds the 10MB limit' },
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }
    const mimeType = (file.mimetype ?? '').split(';')[0].trim().toLowerCase();
    if (!ALLOWED_AUDIO_MIME_TYPES.has(mimeType)) {
      throw new HttpException(
        { code: 'UNSUPPORTED_AUDIO_TYPE', message: `Unsupported audio type "${mimeType || 'unknown'}"` },
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!isSttConfigured()) throw this.notConfigured('STT');
    if (fields.durationMs) await this.assertVoiceQuota(userId, fields.durationMs);

    let result;
    try {
      result = await this.provider.transcribe(file, { language: fields.language });
    } catch (err) {
      throw this.mapProviderError(err);
    }

    const durationMs = fields.durationMs ?? result.durationMs;
    await this.prisma.aiUsage.create({
      data: {
        userId, conversationId: null, provider: result.provider, model: result.model,
        feature: 'stt', durationMs: durationMs ?? null,
      },
    });
    this.metrics?.recordAiUsage('stt');

    let assessment: SpeechAssessment | null = null;
    if (fields.targetText) {
      assessment = assessSpeech({
        transcript: result.transcript, targetText: fields.targetText, durationMs,
      });
      await this.persistAttempt(
        userId, fields.targetText, result.transcript, assessment, durationMs,
      );
    }
    return {
      transcript: result.transcript,
      ...(result.language ?? fields.language
        ? { language: result.language ?? fields.language } : {}),
      ...(durationMs ? { durationMs } : {}),
      assessment,
    };
  }

  async synthesize(userId: string, dto: SpeechSynthesizeDto) {
    if (!isTtsConfigured()) throw this.notConfigured('TTS');
    let result;
    try {
      result = await this.provider.synthesize(dto.text, {
        voice: dto.voice, speed: dto.speed,
      });
    } catch (err) {
      throw this.mapProviderError(err);
    }
    await this.prisma.aiUsage.create({
      data: {
        userId, conversationId: null, provider: result.provider, model: result.model,
        feature: 'tts',
      },
    });
    this.metrics?.recordAiUsage('tts');
    return { audioBase64: result.audio.toString('base64'), mimeType: result.mimeType };
  }

  private async persistAttempt(
    userId: string,
    targetText: string,
    transcript: string,
    assessment: SpeechAssessment,
    durationMs?: number,
  ): Promise<void> {
    await this.prisma.speechAttempt.create({
      data: {
        userId, targetText, transcript,
        scores: assessment as unknown as object,
        durationMs: durationMs ?? null,
      },
    });
  }

  private async assertVoiceQuota(userId: string, durationMs: number): Promise<void> {
    const plan = await this.subscriptions.currentPlanId(userId);
    const limitMinutes = planById(plan).limits.aiVoiceMinutesPerDay;
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const aggregate = await this.prisma.aiUsage.aggregate({
      where: { userId, feature: 'stt', createdAt: { gte: startOfDay } },
      _sum: { durationMs: true },
    });
    const usedMs = aggregate._sum.durationMs ?? 0;
    if (usedMs + durationMs > limitMinutes * 60_000) {
      throw new HttpException(
        {
          code: 'VOICE_QUOTA_EXCEEDED',
          message: `Daily voice quota reached on the ${plan} plan`,
          details: {
            quota: {
              plan, limitMinutes,
              usedMinutes: Math.round((usedMs / 60_000) * 100) / 100,
            },
          },
        },
        HttpStatus.FORBIDDEN,
      );
    }
  }

  private notConfigured(feature: 'STT' | 'TTS'): HttpException {
    const err = new SpeechNotConfiguredError(feature);
    return new HttpException(
      { code: err.code, message: err.message },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private mapProviderError(err: unknown): unknown {
    if (err instanceof SpeechNotConfiguredError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (err instanceof SpeechRateLimitError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (err instanceof SpeechTimeoutError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.GATEWAY_TIMEOUT);
    }
    if (err instanceof SpeechUpstreamError) {
      return new HttpException({ code: err.code, message: err.message }, HttpStatus.BAD_GATEWAY);
    }
    return err;
  }
}
