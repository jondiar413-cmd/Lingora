/**
 * Recorder permission state machine + speech error mapping.
 * expo-av / expo-speech are mocked — no native modules in tests.
 */
jest.mock('expo-av', () => ({
  Audio: {
    requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
    setAudioModeAsync: jest.fn(async () => undefined),
    Recording: { createAsync: jest.fn() },
    RecordingOptionsPresets: { HIGH_QUALITY: {} },
    Sound: { createAsync: jest.fn() },
  },
}));
jest.mock('expo-speech', () => ({
  speak: jest.fn(),
  stop: jest.fn(async () => undefined),
  isSpeakingAsync: jest.fn(async () => false),
}));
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
    api: { get: jest.fn(), post: jest.fn() },
    apiUpload: jest.fn(),
    unwrapList: () => [],
  };
});

import { ApiError, apiUpload } from '../../../lib/api';
import { nextRecorderState, requestMicPermission } from '../recorder';
import { audioFilePart, mapSpeechError, transcribeSpeech } from '../speechApi';
import { isSpeaking, speak, stopSpeaking } from '../tts';
import * as Speech from 'expo-speech';
import { Audio } from 'expo-av';

describe('recorder permission state machine', () => {
  it('walks idle -> requesting -> recording -> stopped', () => {
    let state = nextRecorderState('idle', 'request-permission');
    expect(state).toBe('requesting-permission');
    state = nextRecorderState(state, 'permission-granted');
    expect(state).toBe('recording');
    state = nextRecorderState(state, 'stop');
    expect(state).toBe('stopped');
    expect(nextRecorderState(state, 'reset')).toBe('idle');
  });

  it('permission denial is an explicit state and blocks start', () => {
    const denied = nextRecorderState('requesting-permission', 'permission-denied');
    expect(denied).toBe('permission-denied');
    expect(nextRecorderState(denied, 'start')).toBe('permission-denied');
    // Asking again is allowed (user may have changed system settings).
    expect(nextRecorderState(denied, 'request-permission')).toBe('requesting-permission');
  });

  it('requestMicPermission reflects the native grant', async () => {
    (Audio.requestPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: false });
    await expect(requestMicPermission()).resolves.toBe('denied');
    (Audio.requestPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: true });
    await expect(requestMicPermission()).resolves.toBe('granted');
  });
});

describe('speechApi', () => {
  it('maps 503 SPEECH_NOT_CONFIGURED to not-configured', () => {
    const err = mapSpeechError(
      new ApiError('http', 'Speech not configured', 503, { code: 'SPEECH_NOT_CONFIGURED' }),
    );
    expect(err.kind).toBe('not-configured');
    expect(err.code).toBe('SPEECH_NOT_CONFIGURED');
  });

  it('derives multipart file parts from the recording uri', () => {
    expect(audioFilePart('file:///tmp/rec.m4a')).toEqual({
      uri: 'file:///tmp/rec.m4a', name: 'recording.m4a', type: 'audio/m4a',
    });
    expect(audioFilePart('file:///tmp/rec.wav').type).toBe('audio/wav');
    expect(audioFilePart('file:///tmp/rec.caf').name).toBe('recording.caf');
  });

  it('uploads multipart audio with target/language/duration fields', async () => {
    const upload = apiUpload as jest.Mock;
    upload.mockResolvedValueOnce({ transcript: 'hello', assessment: null });
    const result = await transcribeSpeech({
      uri: 'file:///tmp/rec.m4a', targetText: 'Hello', language: 'en-US', durationMs: 1200,
    });
    expect(result.transcript).toBe('hello');
    expect(upload.mock.calls[0][0]).toBe('/speech/transcribe');
    const form = upload.mock.calls[0][1] as FormData;
    expect(form.get('targetText')).toBe('Hello');
    expect(form.get('language')).toBe('en-US');
    expect(form.get('durationMs')).toBe('1200');
    expect(form.get('audio')).toBeTruthy();
  });
});

describe('tts wrapper', () => {
  it('speaks with language/rate and tracks speaking state', async () => {
    speak('Hello world', { language: 'en-GB', rate: 0.75 });
    expect(Speech.speak).toHaveBeenCalledWith(
      'Hello world',
      expect.objectContaining({ language: 'en-GB', rate: 0.75 }),
    );
    expect(isSpeaking()).toBe(true);
    await stopSpeaking();
    expect(isSpeaking()).toBe(false);
  });

  it('empty text completes immediately without speaking', () => {
    const onDone = jest.fn();
    (Speech.speak as jest.Mock).mockClear();
    speak('   ', { onDone });
    expect(onDone).toHaveBeenCalled();
    expect(Speech.speak).not.toHaveBeenCalled();
  });
});
