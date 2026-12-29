import type { CefrLevel } from './cefr.js';

/**
 * Role-play scenarios + AI feedback modes: PUBLIC metadata only.
 * The scenario system prompts that steer the model live server-side in
 * apps/api (like tutor prompts) and must never be added here — this package
 * ships inside the mobile bundle.
 */
export interface Scenario {
  id: string;
  title: string;
  description: string;
  minLevel: CefrLevel;
}

export const SCENARIOS: Scenario[] = [
  { id: 'travel', title: 'Travel', description: 'Airports, hotels, directions and getting around in a new city.', minLevel: 'A1' },
  { id: 'job-interview', title: 'Job Interview', description: 'Answer interview questions and talk about your experience with confidence.', minLevel: 'B1' },
  { id: 'restaurant', title: 'At a Restaurant', description: 'Order food, ask about the menu and handle the bill politely.', minLevel: 'A1' },
  { id: 'doctor', title: "At the Doctor's", description: 'Describe symptoms, understand advice and ask about treatment.', minLevel: 'A2' },
  { id: 'shopping', title: 'Shopping', description: 'Ask about prices, sizes and returns while shopping.', minLevel: 'A1' },
  { id: 'small-talk', title: 'Small Talk', description: 'Chat about weather, weekends, work and hobbies naturally.', minLevel: 'A1' },
];

export function scenarioById(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

export const DIFFICULTY_LEVELS = ['easy', 'standard', 'challenge'] as const;
export type Difficulty = (typeof DIFFICULTY_LEVELS)[number];

export function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === 'string' && (DIFFICULTY_LEVELS as readonly string[]).includes(value);
}

/**
 * AI interaction modes. `chat` is a normal conversational reply; every other
 * mode asks the model for StructuredFeedback JSON (see below), which the API
 * parses/validates server-side before returning it.
 */
export const FEEDBACK_MODES = [
  'chat',
  'grammar-correction',
  'naturalness',
  'vocabulary',
  'writing-analysis',
  'speaking-assessment',
] as const;
export type FeedbackMode = (typeof FEEDBACK_MODES)[number];

/** Modes that produce StructuredFeedback (everything except plain chat). */
export const STRUCTURED_FEEDBACK_MODES = FEEDBACK_MODES.filter(
  (m): m is Exclude<FeedbackMode, 'chat'> => m !== 'chat',
);

export function isFeedbackMode(value: unknown): value is FeedbackMode {
  return typeof value === 'string' && (FEEDBACK_MODES as readonly string[]).includes(value);
}

export interface FeedbackIssue {
  /** e.g. 'grammar' | 'vocabulary' | 'naturalness' | 'pronunciation' | 'spelling' */
  type: string;
  original: string | null;
  suggestion: string;
  explanation: string;
}

export interface FeedbackVocabularyItem {
  word: string;
  meaning: string;
  example: string;
}

export interface StructuredFeedback {
  mode: Exclude<FeedbackMode, 'chat'>;
  summary: string;
  correctedText: string | null;
  naturalAlternative: string | null;
  /** 0-100, or null when the mode does not score (e.g. pure vocabulary help). */
  score: number | null;
  strengths: string[];
  issues: FeedbackIssue[];
  vocabulary: FeedbackVocabularyItem[];
  nextSteps: string[];
}
