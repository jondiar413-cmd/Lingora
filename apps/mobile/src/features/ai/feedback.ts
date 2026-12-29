import type { StructuredFeedback } from './types';

/**
 * Pure shaping of StructuredFeedback into render-ready sections. Defensive:
 * the backend contract promises these fields, but a partial payload must
 * degrade to fewer sections instead of crashing the chat screen.
 */
export interface FeedbackSections {
  summary: string | null;
  correctedText: string | null;
  naturalAlternative: string | null;
  /** 0..100, clamped; null when the payload carries no usable score. */
  score: number | null;
  strengths: string[];
  issues: { type: string; original: string; suggestion: string; explanation: string }[];
  vocabulary: { word: string; meaning: string; example: string }[];
  nextSteps: string[];
  hasContent: boolean;
}

function cleanString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function cleanStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => cleanString(v))
    .filter((v): v is string => v !== null);
}

export function shapeFeedback(
  feedback: StructuredFeedback | null | undefined,
): FeedbackSections {
  const empty: FeedbackSections = {
    summary: null, correctedText: null, naturalAlternative: null, score: null,
    strengths: [], issues: [], vocabulary: [], nextSteps: [], hasContent: false,
  };
  if (!feedback || typeof feedback !== 'object') return empty;

  const rawScore = typeof feedback.score === 'number' && Number.isFinite(feedback.score)
    ? Math.round(Math.max(0, Math.min(100, feedback.score)))
    : null;

  const issues = Array.isArray(feedback.issues)
    ? feedback.issues
        .filter((i) => i && typeof i === 'object')
        .map((i) => ({
          type: cleanString(i.type) ?? 'issue',
          original: cleanString(i.original) ?? '',
          suggestion: cleanString(i.suggestion) ?? '',
          explanation: cleanString(i.explanation) ?? '',
        }))
        .filter((i) => i.original || i.suggestion || i.explanation)
    : [];

  const vocabulary = Array.isArray(feedback.vocabulary)
    ? feedback.vocabulary
        .filter((v) => v && typeof v === 'object')
        .map((v) => ({
          word: cleanString(v.word) ?? '',
          meaning: cleanString(v.meaning) ?? '',
          example: cleanString(v.example) ?? '',
        }))
        .filter((v) => v.word.length > 0)
    : [];

  const sections: FeedbackSections = {
    summary: cleanString(feedback.summary),
    correctedText: cleanString(feedback.correctedText),
    naturalAlternative: cleanString(feedback.naturalAlternative),
    score: rawScore,
    strengths: cleanStringList(feedback.strengths),
    issues,
    vocabulary,
    nextSteps: cleanStringList(feedback.nextSteps),
    hasContent: false,
  };
  sections.hasContent = Boolean(
    sections.summary || sections.correctedText || sections.naturalAlternative ||
    sections.score !== null || sections.strengths.length || sections.issues.length ||
    sections.vocabulary.length || sections.nextSteps.length,
  );
  return sections;
}
