/**
 * Exam scoring estimates + generic exam results + timer helpers.
 *
 * IELTS/TOEFL conversions here are ESTIMATES for practice feedback, not
 * official score conversions: real IELTS raw-to-band tables vary slightly by
 * test version, and TOEFL scaling is equated per form. The IELTS table below
 * follows the commonly published Listening/Reading raw-score bands (out of
 * 40) generalised by ratio, so it also works for shorter practice sections.
 */

export type IeltsSection = 'listening' | 'reading' | 'writing' | 'speaking';
export type ToeflSection = 'reading' | 'listening' | 'speaking' | 'writing';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function ratio(rawScore: number, total: number): number {
  if (!Number.isFinite(rawScore) || !Number.isFinite(total) || total <= 0) return 0;
  return clamp(rawScore / total, 0, 1);
}

/** Round to the nearest IELTS half band, clamped to 0-9 (.25/.75 round up). */
export function roundIeltsBand(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return clamp(Math.round(value * 2) / 2, 0, 9);
}

// Minimum raw score (out of 40) commonly published for each band.
const IELTS_RAW_TABLE: ReadonlyArray<readonly [minRaw: number, band: number]> = [
  [39, 9], [37, 8.5], [35, 8], [33, 7.5], [30, 7], [26, 6.5], [23, 6],
  [18, 5.5], [16, 5], [13, 4.5], [10, 4], [8, 3.5], [6, 3], [4, 2.5],
  [2, 2], [1, 1],
];

/**
 * Estimate an IELTS band (0-9, half-band steps) from a raw score.
 * Listening/Reading use the raw-score table scaled by ratio. Writing and
 * Speaking are examiner-banded rather than raw-scored, so when `total <= 9`
 * the raw score is treated as an already-awarded band and half-rounded.
 */
export function estimateIeltsBand(
  rawScore: number,
  total: number,
  section?: IeltsSection,
): number {
  if ((section === 'writing' || section === 'speaking') && total > 0 && total <= 9) {
    return roundIeltsBand(rawScore);
  }
  const equivalentRaw = ratio(rawScore, total) * 40;
  for (const [minRaw, band] of IELTS_RAW_TABLE) {
    if (equivalentRaw >= minRaw) return band;
  }
  return 0;
}

/**
 * Overall IELTS band: mean of the section bands rounded to the nearest
 * half band (IELTS rounds .25 up to .5 and .75 up to the next whole band,
 * which is exactly nearest-half rounding). Empty input yields 0.
 */
export function ieltsOverallBand(
  bands: readonly number[] | Partial<Record<IeltsSection, number>>,
): number {
  const values = (Array.isArray(bands) ? bands : Object.values(bands))
    .filter((b): b is number => typeof b === 'number' && Number.isFinite(b));
  if (values.length === 0) return 0;
  return roundIeltsBand(values.reduce((sum, b) => sum + clamp(b, 0, 9), 0) / values.length);
}

export interface IeltsResult {
  sections: Partial<Record<IeltsSection, number>>;
  overall: number;
}

/** Estimate per-section bands plus the overall band from raw section scores. */
export function estimateIeltsResult(
  sections: Partial<Record<IeltsSection, { rawScore: number; total: number }>>,
): IeltsResult {
  const estimated: Partial<Record<IeltsSection, number>> = {};
  for (const [section, score] of Object.entries(sections)) {
    if (!score) continue;
    estimated[section as IeltsSection] = estimateIeltsBand(
      score.rawScore, score.total, section as IeltsSection,
    );
  }
  return { sections: estimated, overall: ieltsOverallBand(estimated) };
}

/** Estimate a TOEFL iBT section score (0-30) from a raw score, linearly. */
export function estimateToeflSectionScore(rawScore: number, total: number): number {
  return clamp(Math.round(ratio(rawScore, total) * 30), 0, 30);
}

export interface ToeflResult {
  sections: Partial<Record<ToeflSection, number>>;
  /** Sum of the estimated section scores present, clamped to 0-120. */
  total: number;
}

/** Estimate TOEFL section scores (0-30 each) and the total (0-120). */
export function estimateToeflResult(
  sections: Partial<Record<ToeflSection, { rawScore: number; total: number }>>,
): ToeflResult {
  const estimated: Partial<Record<ToeflSection, number>> = {};
  let total = 0;
  for (const [section, score] of Object.entries(sections)) {
    if (!score) continue;
    const scaled = estimateToeflSectionScore(score.rawScore, score.total);
    estimated[section as ToeflSection] = scaled;
    total += scaled;
  }
  return { sections: estimated, total: clamp(total, 0, 120) };
}

export interface ExamAnswer {
  questionId?: string;
  skill?: string;
  /** Pre-graded correctness; takes precedence over the option ids. */
  correct?: boolean;
  selectedOptionId?: string | null;
  correctOptionId?: string;
}

export interface ExamSkillBreakdown {
  skill: string;
  total: number;
  correct: number;
  percent: number;
}

export interface ExamScoreResult {
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  /** Rounded percentage correct, 0-100. */
  percent: number;
  bySkill: Record<string, ExamSkillBreakdown>;
  /** Skills below the weakness threshold, weakest (lowest percent) first. */
  weaknesses: ExamSkillBreakdown[];
  weakSkills: string[];
}

export interface ScoreExamOptions {
  /** Skills scoring strictly below this percent are weaknesses. Default 60. */
  weaknessThresholdPercent?: number;
}

/** Score a generic exam/mock test with a per-skill breakdown. */
export function scoreExam(
  answers: readonly ExamAnswer[],
  options: ScoreExamOptions = {},
): ExamScoreResult {
  const threshold = options.weaknessThresholdPercent ?? 60;
  const bySkill: Record<string, ExamSkillBreakdown> = {};
  let correct = 0;
  let unanswered = 0;

  for (const answer of answers) {
    const answered = answer.correct !== undefined || answer.selectedOptionId != null;
    const ok = answer.correct
      ?? (answer.selectedOptionId != null
        && answer.correctOptionId !== undefined
        && answer.selectedOptionId === answer.correctOptionId);
    if (ok) correct++;
    else if (!answered) unanswered++;
    if (answer.skill) {
      const entry = bySkill[answer.skill]
        ?? (bySkill[answer.skill] = { skill: answer.skill, total: 0, correct: 0, percent: 0 });
      entry.total++;
      if (ok) entry.correct++;
    }
  }
  for (const entry of Object.values(bySkill)) {
    entry.percent = entry.total ? Math.round((entry.correct / entry.total) * 100) : 0;
  }
  const weaknesses = Object.values(bySkill)
    .filter((entry) => entry.percent < threshold)
    .sort((a, b) => a.percent - b.percent || (a.skill < b.skill ? -1 : 1));

  return {
    total: answers.length,
    correct,
    incorrect: answers.length - correct - unanswered,
    unanswered,
    percent: answers.length ? Math.round((correct / answers.length) * 100) : 0,
    bySkill,
    weaknesses,
    weakSkills: weaknesses.map((w) => w.skill),
  };
}

function toTime(value: Date | string | number): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/** Deadline instant for an exam started at `startedAt` lasting `durationSeconds`. */
export function examDeadline(
  startedAt: Date | string | number,
  durationSeconds: number,
): Date {
  return new Date(toTime(startedAt) + Math.max(0, durationSeconds) * 1000);
}

/** Whole seconds left before the deadline (rounded up, never negative). */
export function examRemainingSeconds(
  startedAt: Date | string | number,
  durationSeconds: number,
  now: Date = new Date(),
): number {
  const deadline = toTime(startedAt) + Math.max(0, durationSeconds) * 1000;
  if (Number.isNaN(deadline)) return 0;
  return Math.max(0, Math.ceil((deadline - now.getTime()) / 1000));
}

/** True once the deadline is reached (expired at the deadline instant). */
export function isExamExpired(
  startedAt: Date | string | number,
  durationSeconds: number,
  now: Date = new Date(),
): boolean {
  return examRemainingSeconds(startedAt, durationSeconds, now) === 0;
}
