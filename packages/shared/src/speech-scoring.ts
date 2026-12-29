/**
 * Pure pronunciation/reading-aloud scoring from a transcript vs a target
 * text. No audio analysis: this scores WHAT was recognised (word accuracy,
 * completeness, pace/fluency from duration or word timings), which is what
 * an on-device or server STT transcript can honestly support.
 */

export interface WordTiming {
  word: string;
  startMs: number;
  endMs: number;
}

export interface SpeechAssessmentInput {
  transcript: string;
  targetText: string;
  durationMs?: number;
  wordTimings?: WordTiming[];
}

export type PerWordStatus = 'correct' | 'missing' | 'substituted';

export interface PerWordResult {
  word: string;
  status: PerWordStatus;
  /** What was heard instead (substituted only), else null. */
  heard: string | null;
}

export interface SpeechAssessment {
  /** 0-100. Correct words over the longer of target/transcript, so extra words penalise. */
  wordAccuracy: number;
  /** 0-100. Share of target words attempted (correct or substituted). */
  completeness: number;
  /** 0-100. Pace/pause based when timing is known; falls back to completeness. */
  fluencyScore: number;
  /** 0-100 weighted: 50% accuracy, 30% completeness, 20% fluency. */
  overallScore: number;
  wordsPerMinute: number | null;
  matchedWords: string[];
  missingWords: string[];
  extraWords: string[];
  perWord: PerWordResult[];
}

const CONTRACTIONS: Record<string, string> = {
  "i'm": 'i am', "you're": 'you are', "he's": 'he is', "she's": 'she is',
  "it's": 'it is', "we're": 'we are', "they're": 'they are',
  "i've": 'i have', "you've": 'you have', "we've": 'we have', "they've": 'they have',
  "i'll": 'i will', "you'll": 'you will', "he'll": 'he will', "she'll": 'she will',
  "we'll": 'we will', "they'll": 'they will', "i'd": 'i would', "you'd": 'you would',
  "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "can't": 'cannot',
  "couldn't": 'could not', "won't": 'will not', "wouldn't": 'would not',
  "isn't": 'is not', "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not',
  "haven't": 'have not', "hasn't": 'has not', "let's": 'let us', "that's": 'that is',
  "what's": 'what is', "there's": 'there is', "gonna": 'going to', "wanna": 'want to',
};

/** Lowercase, expand common contractions, strip punctuation, collapse spaces. */
export function normalizeSpeechText(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ');
  return cleaned
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => CONTRACTIONS[w] ?? w.replace(/^'+|'+$/g, ''))
    .filter(Boolean)
    .join(' ');
}

export function tokenizeSpeechText(text: string): string[] {
  const normalized = normalizeSpeechText(text);
  return normalized ? normalized.split(' ') : [];
}

type Op =
  | { kind: 'match'; target: string }
  | { kind: 'substitute'; target: string; heard: string }
  | { kind: 'missing'; target: string }
  | { kind: 'extra'; heard: string };

/**
 * Word-level Levenshtein alignment (match/substitute/delete/insert, unit
 * costs). Backtracking prefers match > missing > extra > substitute so the
 * result is deterministic for a given pair.
 */
function alignWords(target: string[], heard: string[]): Op[] {
  const n = target.length;
  const m = heard.length;
  const dp: number[][] = Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: m + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + (target[i - 1] === heard[j - 1] ? 0 : 1),
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
      );
    }
  }
  const ops: Op[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && target[i - 1] === heard[j - 1] && dp[i][j] === dp[i - 1][j - 1]) {
      ops.push({ kind: 'match', target: target[i - 1] });
      i--; j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      // Missing/extra before substitute: on a tie (e.g. "a coffee" heard as
      // "coffee now") preserving the real match beats two substitutions.
      ops.push({ kind: 'missing', target: target[i - 1] });
      i--;
    } else if (j > 0 && dp[i][j] === dp[i][j - 1] + 1) {
      ops.push({ kind: 'extra', heard: heard[j - 1] });
      j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      ops.push({ kind: 'substitute', target: target[i - 1], heard: heard[j - 1] });
      i--; j--;
    } else {
      ops.push({ kind: 'extra', heard: heard[j - 1] });
      j--;
    }
  }
  return ops.reverse();
}

const clamp100 = (v: number) => Math.max(0, Math.min(100, Math.round(v)));

/**
 * Fluency from pace: 90-170 wpm is a comfortable learner band (100).
 * Slower/faster decays linearly. Long pauses (>700ms gaps in word timings)
 * subtract up to 30 points.
 */
function fluencyFromPace(wpm: number, timings?: WordTiming[]): number {
  let score: number;
  if (wpm >= 90 && wpm <= 170) score = 100;
  else if (wpm < 90) score = (wpm / 90) * 100;
  else score = Math.max(40, 100 - (wpm - 170) * 0.5);
  if (timings && timings.length > 1) {
    let longPauses = 0;
    for (let k = 1; k < timings.length; k++) {
      if (timings[k].startMs - timings[k - 1].endMs > 700) longPauses++;
    }
    score -= Math.min(30, longPauses * 6);
  }
  return clamp100(score);
}

export function assessSpeech(input: SpeechAssessmentInput): SpeechAssessment {
  const target = tokenizeSpeechText(input.targetText);
  const heard = tokenizeSpeechText(input.transcript);
  const ops = alignWords(target, heard);

  const matchedWords: string[] = [];
  const missingWords: string[] = [];
  const extraWords: string[] = [];
  const perWord: PerWordResult[] = [];
  let substituted = 0;
  for (const op of ops) {
    if (op.kind === 'match') {
      matchedWords.push(op.target);
      perWord.push({ word: op.target, status: 'correct', heard: null });
    } else if (op.kind === 'substitute') {
      substituted++;
      perWord.push({ word: op.target, status: 'substituted', heard: op.heard });
    } else if (op.kind === 'missing') {
      missingWords.push(op.target);
      perWord.push({ word: op.target, status: 'missing', heard: null });
    } else {
      extraWords.push(op.heard);
    }
  }

  const wordAccuracy = target.length === 0 && heard.length === 0
    ? 0
    : clamp100((matchedWords.length / Math.max(target.length, heard.length, 1)) * 100);
  const completeness = target.length === 0
    ? 0
    : clamp100(((matchedWords.length + substituted) / target.length) * 100);

  // Pace: prefer explicit duration, else derive the span from word timings.
  let durationMs = input.durationMs;
  if ((!durationMs || durationMs <= 0) && input.wordTimings?.length) {
    const first = input.wordTimings[0];
    const last = input.wordTimings[input.wordTimings.length - 1];
    durationMs = last.endMs - first.startMs;
  }
  const wordsPerMinute = durationMs && durationMs > 0 && heard.length > 0
    ? Math.round(heard.length / (durationMs / 60_000))
    : null;
  // Without any timing we cannot judge pace; completeness is the honest proxy.
  const fluencyScore = wordsPerMinute === null
    ? completeness
    : fluencyFromPace(wordsPerMinute, input.wordTimings);

  const overallScore = clamp100(
    wordAccuracy * 0.5 + completeness * 0.3 + fluencyScore * 0.2,
  );

  return {
    wordAccuracy,
    completeness,
    fluencyScore,
    overallScore,
    wordsPerMinute,
    matchedWords,
    missingWords,
    extraWords,
    perWord,
  };
}
