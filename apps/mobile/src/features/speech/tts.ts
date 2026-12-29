import { useEffect, useState } from 'react';
import * as Speech from 'expo-speech';

/**
 * On-device text-to-speech wrapper (expo-speech). This is the device voice,
 * clearly labeled as such in the UI — it is not a server AI voice and needs
 * no network or API key.
 */
export type TtsLanguage = 'en-US' | 'en-GB';

export interface SpeakOptions {
  rate?: number; // 0.75 / 1 / 1.25 in the UI; expo-speech accepts ~0.1..2
  language?: TtsLanguage;
  onDone?: () => void;
  onStopped?: () => void;
  onError?: (error: Error) => void;
}

let speaking = false;
const listeners = new Set<(value: boolean) => void>();

function setSpeaking(value: boolean) {
  if (speaking === value) return;
  speaking = value;
  listeners.forEach((listener) => listener(value));
}

export function isSpeaking(): boolean {
  return speaking;
}

/** React state helper mirroring the module-level speaking flag. */
export function useIsSpeaking(): boolean {
  const [value, setValue] = useState(speaking);
  useEffect(() => {
    listeners.add(setValue);
    setValue(speaking);
    return () => {
      listeners.delete(setValue);
    };
  }, []);
  return value;
}

export function speak(text: string, options: SpeakOptions = {}): void {
  const trimmed = text.trim();
  if (!trimmed) {
    options.onDone?.();
    return;
  }
  // Stop any current utterance first so segments never overlap.
  void Speech.stop();
  setSpeaking(true);
  Speech.speak(trimmed, {
    language: options.language ?? 'en-US',
    rate: options.rate ?? 1,
    onDone: () => {
      setSpeaking(false);
      options.onDone?.();
    },
    onStopped: () => {
      setSpeaking(false);
      options.onStopped?.();
    },
    onError: (error) => {
      setSpeaking(false);
      options.onError?.(error instanceof Error ? error : new Error(String(error)));
    },
  });
}

export async function stopSpeaking(): Promise<void> {
  setSpeaking(false);
  await Speech.stop();
}

export function isSpeakingAsync(): Promise<boolean> {
  return Speech.isSpeakingAsync();
}
