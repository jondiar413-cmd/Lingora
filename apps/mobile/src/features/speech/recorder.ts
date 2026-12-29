import { Audio } from 'expo-av';

/**
 * Microphone recording wrapper (expo-av). Permission denial is an explicit,
 * honest state — the UI explains it and offers the typed-transcript fallback
 * instead of pretending recording worked.
 */
export type RecorderState =
  | 'idle'
  | 'requesting-permission'
  | 'recording'
  | 'stopped'
  | 'permission-denied'
  | 'error';

export type RecorderEvent =
  | 'request-permission'
  | 'permission-granted'
  | 'permission-denied'
  | 'start'
  | 'stop'
  | 'fail'
  | 'reset';

/** Pure recorder state machine (unit-tested without native modules). */
export function nextRecorderState(state: RecorderState, event: RecorderEvent): RecorderState {
  switch (event) {
    case 'request-permission':
      return state === 'recording' ? state : 'requesting-permission';
    case 'permission-granted':
      return 'recording';
    case 'permission-denied':
      return 'permission-denied';
    case 'start':
      return state === 'permission-denied' ? state : 'recording';
    case 'stop':
      return state === 'recording' ? 'stopped' : state;
    case 'fail':
      return 'error';
    case 'reset':
      return 'idle';
    default:
      return state;
  }
}

export interface RecordingResult {
  uri: string;
  durationMs: number;
}

export async function requestMicPermission(): Promise<'granted' | 'denied'> {
  const response = await Audio.requestPermissionsAsync();
  return response.granted ? 'granted' : 'denied';
}

/**
 * One-shot recorder: start() requests permission and begins capture;
 * stop() unloads and returns uri+duration; cancel() unloads and discards.
 * Always unload — a leaked Recording keeps the mic/audio session busy.
 */
export class VoiceRecorder {
  private recording: Audio.Recording | null = null;
  private startedAt = 0;

  async start(): Promise<'recording' | 'permission-denied'> {
    await this.cancel();
    const permission = await requestMicPermission();
    if (permission !== 'granted') return 'permission-denied';
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
    });
    const { recording } = await Audio.Recording.createAsync(
      Audio.RecordingOptionsPresets.HIGH_QUALITY,
    );
    this.recording = recording;
    this.startedAt = Date.now();
    return 'recording';
  }

  async stop(): Promise<RecordingResult | null> {
    const recording = this.recording;
    this.recording = null;
    if (!recording) return null;
    try {
      const status = await recording.getStatusAsync();
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      if (!uri) return null;
      const durationMs =
        status.isRecording || 'durationMillis' in status
          ? (status as { durationMillis?: number }).durationMillis ??
            Date.now() - this.startedAt
          : Date.now() - this.startedAt;
      return { uri, durationMs: Math.max(0, Math.round(durationMs)) };
    } finally {
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => undefined);
    }
  }

  async cancel(): Promise<void> {
    const recording = this.recording;
    this.recording = null;
    if (recording) {
      await recording.stopAndUnloadAsync().catch(() => undefined);
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => undefined);
    }
  }
}

/** Load a recording for playback; caller must unload the returned sound. */
export async function loadPlayback(uri: string): Promise<Audio.Sound> {
  await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
  const { sound } = await Audio.Sound.createAsync({ uri });
  return sound;
}
