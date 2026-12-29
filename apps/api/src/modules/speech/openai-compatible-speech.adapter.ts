import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import { getEnv, isSttConfigured, isTtsConfigured } from '../../common/config/env';
import {
  SpeechNotConfiguredError, SpeechRateLimitError, SpeechTimeoutError,
  SpeechUpstreamError, type SpeechProvider, type SynthesisResult,
  type TranscriptionResult, type UploadedAudioFile,
} from './speech-provider.interface';

/**
 * OpenAI-compatible speech adapter:
 *   STT: POST {STT_BASE_URL}/audio/transcriptions (multipart)
 *   TTS: POST {TTS_BASE_URL}/audio/speech (JSON -> audio bytes)
 * Keys come from the server environment only, are never logged or
 * returned, and missing config throws SpeechNotConfiguredError (503).
 * Logs carry request id / status / latency / model only.
 */
@Injectable()
export class OpenAiCompatibleSpeechAdapter implements SpeechProvider {
  readonly name = 'openai-compatible';
  private readonly logger = new Logger(OpenAiCompatibleSpeechAdapter.name);

  async transcribe(
    file: UploadedAudioFile,
    options: { language?: string },
  ): Promise<TranscriptionResult> {
    const env = getEnv();
    if (!isSttConfigured(env)) throw new SpeechNotConfiguredError('STT');
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }),
      file.originalname || 'audio',
    );
    form.append('model', env.STT_MODEL);
    form.append('response_format', 'json');
    if (options.language) form.append('language', options.language);

    const response = await this.post(
      `${env.STT_BASE_URL.replace(/\/+$/, '')}/audio/transcriptions`,
      env.STT_API_KEY,
      env.STT_MODEL,
      { body: form },
    );
    const json = (await response.json()) as {
      text?: string; language?: string; duration?: number;
    };
    if (typeof json.text !== 'string') {
      throw new SpeechUpstreamError('Speech provider returned no transcript');
    }
    return {
      transcript: json.text,
      ...(json.language ? { language: json.language } : {}),
      ...(typeof json.duration === 'number'
        ? { durationMs: Math.round(json.duration * 1000) } : {}),
      provider: this.name,
      model: env.STT_MODEL,
    };
  }

  async synthesize(
    text: string,
    options: { voice?: string; speed?: number },
  ): Promise<SynthesisResult> {
    const env = getEnv();
    if (!isTtsConfigured(env)) throw new SpeechNotConfiguredError('TTS');
    const response = await this.post(
      `${env.TTS_BASE_URL.replace(/\/+$/, '')}/audio/speech`,
      env.TTS_API_KEY,
      env.TTS_MODEL,
      {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: env.TTS_MODEL,
          input: text,
          voice: options.voice || env.TTS_VOICE || 'alloy',
          ...(options.speed ? { speed: options.speed } : {}),
          response_format: 'mp3',
        }),
      },
    );
    const audio = Buffer.from(await response.arrayBuffer());
    if (audio.length === 0) {
      throw new SpeechUpstreamError('Speech provider returned empty audio');
    }
    return {
      audio,
      mimeType: response.headers?.get?.('content-type')?.split(';')[0] || 'audio/mpeg',
      provider: this.name,
      model: env.TTS_MODEL,
    };
  }

  private async post(
    url: string,
    apiKey: string,
    model: string,
    init: { headers?: Record<string, string>; body: FormData | string },
  ): Promise<Response> {
    const requestId = randomUUID();
    const startedAt = Date.now();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 60_000);
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'X-Request-Id': requestId,
          ...(init.headers ?? {}),
        },
        body: init.body,
      });
    } catch (err) {
      if (timedOut || (err as Error).name === 'AbortError') {
        this.logger.warn(
          `speech request ${requestId} status=timeout latencyMs=${Date.now() - startedAt} model=${model}`,
        );
        throw new SpeechTimeoutError();
      }
      throw new SpeechUpstreamError(`Speech provider unreachable: ${(err as Error).name}`);
    } finally {
      clearTimeout(timer);
    }
    this.logger.log(
      `speech request ${requestId} status=${response.status} latencyMs=${Date.now() - startedAt} model=${model}`,
    );
    if (response.ok) return response;
    // Status only — the upstream body may echo request details.
    if (response.status === 429) throw new SpeechRateLimitError();
    throw new SpeechUpstreamError(`Speech provider error (HTTP ${response.status})`);
  }
}
