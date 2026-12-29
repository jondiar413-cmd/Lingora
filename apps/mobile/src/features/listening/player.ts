/**
 * Pure listening-player state logic (segment navigation, speed, subtitles,
 * answer scoring) — unit-tested without TTS or UI.
 */
export const LISTENING_SPEEDS = [0.75, 1, 1.25] as const;
export type ListeningSpeed = (typeof LISTENING_SPEEDS)[number];

export interface PlayerState {
  segmentIndex: number;
  speed: ListeningSpeed;
  subtitlesVisible: boolean;
  playing: boolean;
}

export const initialPlayerState: PlayerState = {
  segmentIndex: 0,
  speed: 1,
  subtitlesVisible: true,
  playing: false,
};

export function clampSegment(index: number, segmentCount: number): number {
  if (segmentCount <= 0) return 0;
  return Math.max(0, Math.min(segmentCount - 1, Math.trunc(index)));
}

export function nextSegment(state: PlayerState, segmentCount: number): PlayerState {
  return { ...state, segmentIndex: clampSegment(state.segmentIndex + 1, segmentCount) };
}

export function prevSegment(state: PlayerState, segmentCount: number): PlayerState {
  return { ...state, segmentIndex: clampSegment(state.segmentIndex - 1, segmentCount) };
}

/** Index after the current segment finishes, or null at the end (stop). */
export function advanceAfterSegment(
  state: PlayerState,
  segmentCount: number,
): PlayerState | null {
  if (state.segmentIndex >= segmentCount - 1) return null;
  return { ...state, segmentIndex: state.segmentIndex + 1 };
}

export function isLastSegment(state: PlayerState, segmentCount: number): boolean {
  return segmentCount > 0 && state.segmentIndex >= segmentCount - 1;
}

export function setSpeed(state: PlayerState, speed: number): PlayerState {
  const allowed = LISTENING_SPEEDS.includes(speed as ListeningSpeed)
    ? (speed as ListeningSpeed)
    : 1;
  return { ...state, speed: allowed };
}

export function toggleSubtitles(state: PlayerState): PlayerState {
  return { ...state, subtitlesVisible: !state.subtitlesVisible };
}

export function setPlaying(state: PlayerState, playing: boolean): PlayerState {
  return { ...state, playing };
}

export function resetPlayer(state: PlayerState): PlayerState {
  return { ...initialPlayerState, speed: state.speed, subtitlesVisible: state.subtitlesVisible };
}

export interface AnswerScore {
  correct: number;
  total: number;
  perQuestion: Record<string, boolean>;
}

export function scoreAnswers(
  questions: { id: string; correctOptionId: string }[],
  answers: Record<string, string>,
): AnswerScore {
  const perQuestion: Record<string, boolean> = {};
  let correct = 0;
  for (const q of questions) {
    const ok = answers[q.id] === q.correctOptionId;
    perQuestion[q.id] = ok;
    if (ok) correct += 1;
  }
  return { correct, total: questions.length, perQuestion };
}
