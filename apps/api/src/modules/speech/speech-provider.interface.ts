/**
 * Speech provider abstraction (STT + TTS). The only adapter today is
 * OpenAI-compatible (/audio/transcriptions, /audio/speech); add vendor
 * adapters beside it and select by STT_PROVIDER / TTS_PROVIDER env.
 * When env is missing, adapters throw SpeechNotConfiguredError — the API
 * returns an honest 503 SPEECH_NOT_CONFIGURED, never a fake transcript
 * or silent audio.
 */
export interface UploadedAudioFile {
  buffer: Buffer;
  mimetype: string;
  size: number;
  originalname?: string;
}

export interface TranscriptionResult {
  transcript: string;
  language?: string;
  durationMs?: number;
  provider: string;
  model: string;
}

export interface SynthesisResult {
  audio: Buffer;
  mimeType: string;
  provider: string;
  model: string;
}

export interface SpeechProvider {
  readonly name: string;
  transcribe(
    file: UploadedAudioFile,
    options: { language?: string },
  ): Promise<TranscriptionResult>;
  synthesize(
    text: string,
    options: { voice?: string; speed?: number },
  ): Promise<SynthesisResult>;
}

export const SPEECH_PROVIDER = Symbol('SPEECH_PROVIDER');

export class SpeechNotConfiguredError extends Error {
  readonly code = 'SPEECH_NOT_CONFIGURED';
  constructor(feature: 'STT' | 'TTS') {
    super(feature === 'STT'
      ? 'Speech-to-text is not configured on the server (set STT_API_KEY, STT_BASE_URL and STT_MODEL)'
      : 'Text-to-speech is not configured on the server (set TTS_API_KEY, TTS_BASE_URL and TTS_MODEL)');
    this.name = 'SpeechNotConfiguredError';
  }
}

export class SpeechUpstreamError extends Error {
  readonly code: string = 'SPEECH_UPSTREAM_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'SpeechUpstreamError';
  }
}

export class SpeechRateLimitError extends SpeechUpstreamError {
  override readonly code = 'SPEECH_RATE_LIMITED';
  constructor() {
    super('Speech provider rate limit reached; try again shortly');
    this.name = 'SpeechRateLimitError';
  }
}

export class SpeechTimeoutError extends SpeechUpstreamError {
  override readonly code = 'SPEECH_TIMEOUT';
  constructor() {
    super('Speech provider timed out');
    this.name = 'SpeechTimeoutError';
  }
}
