import { api, apiUpload } from '../../lib/api';
import { AiApiError, errorCode, mapAiError } from '../ai/aiApi';

/**
 * Speech scoring client. Assessment is computed by the backend from a
 * transcript; transcription needs server STT. When STT is unconfigured the
 * backend returns 503 SPEECH_NOT_CONFIGURED — surfaced as the typed
 * 'not-configured' kind so the UI can offer the manual-transcript fallback.
 * The app never invents a transcript or a score.
 */
export type PerWordStatus = 'correct' | 'missing' | 'substituted' | string;

export interface SpeechAssessment {
  wordAccuracy: number;
  completeness: number;
  fluencyScore: number;
  overallScore: number;
  wordsPerMinute: number;
  matchedWords: string[];
  missingWords: string[];
  extraWords: string[];
  perWord: { word: string; status: PerWordStatus; heard: string | null }[];
}

export interface TranscribeResult {
  transcript: string;
  assessment: SpeechAssessment | null;
}

export function mapSpeechError(err: unknown): AiApiError {
  const code = err && typeof err === 'object' && 'body' in err
    ? errorCode((err as { body?: unknown }).body)
    : undefined;
  if (code === 'SPEECH_NOT_CONFIGURED') {
    const mapped = mapAiError(err);
    return new AiApiError('not-configured', mapped.message, mapped.status, code);
  }
  return mapAiError(err);
}

function unwrapData<T>(payload: unknown): T {
  const root = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : null;
  if (root && root.data && typeof root.data === 'object' && Object.keys(root).length === 1) {
    return root.data as T;
  }
  return payload as T;
}

export async function assessSpeech(req: {
  transcript: string;
  targetText: string;
  durationMs?: number;
}): Promise<SpeechAssessment> {
  try {
    return unwrapData<SpeechAssessment>(await api.post<unknown>('/speech/assess', req));
  } catch (err) {
    throw mapSpeechError(err);
  }
}

/** File name/type for the multipart 'audio' part, derived from the uri. */
export function audioFilePart(uri: string): { uri: string; name: string; type: string } {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.wav')) return { uri, name: 'recording.wav', type: 'audio/wav' };
  if (lower.endsWith('.mp3')) return { uri, name: 'recording.mp3', type: 'audio/mpeg' };
  if (lower.endsWith('.caf')) return { uri, name: 'recording.caf', type: 'audio/x-caf' };
  if (lower.endsWith('.3gp')) return { uri, name: 'recording.3gp', type: 'audio/3gpp' };
  // expo-av HIGH_QUALITY records .m4a on iOS/Android.
  return { uri, name: 'recording.m4a', type: 'audio/m4a' };
}

export async function transcribeSpeech(req: {
  uri: string;
  targetText?: string;
  language?: string;
  durationMs?: number;
}): Promise<TranscribeResult> {
  const form = new FormData();
  // React Native FormData accepts {uri,name,type} file parts.
  form.append('audio', audioFilePart(req.uri) as unknown as Blob);
  if (req.targetText) form.append('targetText', req.targetText);
  if (req.language) form.append('language', req.language);
  if (req.durationMs !== undefined) form.append('durationMs', String(req.durationMs));
  try {
    return unwrapData<TranscribeResult>(await apiUpload<unknown>('/speech/transcribe', form));
  } catch (err) {
    throw mapSpeechError(err);
  }
}
