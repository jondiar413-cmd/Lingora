import { CEFR_LEVELS, cefrIndex, type CefrLevel } from './cefr.js';

/**
 * Placement-test CEFR estimation (A0–C2). Pure logic: the API owns the
 * question bank and the correct answers (they must never ship in the client
 * bundle via this package); callers pass already-scored answers in.
 *
 * Method: a level counts as "mastered" at >= MASTERY_THRESHOLD accuracy.
 * The estimate is the highest level in the contiguous mastered run starting
 * at the lowest tested level — guessing a few C1 items right cannot promote
 * a learner who failed A2. If even the lowest tested level is not mastered,
 * the estimate is one level below it (floored at A0): the learner has not
 * yet demonstrated that level. Untested levels above the run stop it;
 * levels below the lowest tested one are simply not evidenced (the API
 * bank covers every level, so this only matters for partial submissions).
 *
 * This is a starter placement heuristic, not a calibrated IRT model: item
 * difficulty is the authored CEFR tag only, and productive skills
 * (speaking/writing) are not measured by multiple-choice items.
 */
export const PLACEMENT_MASTERY_THRESHOLD = 0.7;
/** Accuracy at/above this on the next level flags the learner as borderline. */
export const PLACEMENT_BORDERLINE_THRESHOLD = 0.5;

export interface PlacementAnswer {
  level: CefrLevel;
  skill: string;
  correct: boolean;
}

export interface PlacementLevelScore {
  level: CefrLevel;
  total: number;
  correct: number;
  /** 0–100, or null when the level was not tested. */
  accuracyPercent: number | null;
  mastered: boolean;
}

export interface PlacementSkillScore {
  skill: string;
  total: number;
  correct: number;
  accuracyPercent: number;
}

export type PlacementConfidence = 'low' | 'medium' | 'high';

export interface PlacementEstimate {
  /** Estimated current CEFR level, A0–C2. */
  level: CefrLevel;
  /** Level to start studying at (the estimate; A0 learners start at A0). */
  recommendedStartLevel: CefrLevel;
  /** Next level above the estimate, or null at C2. */
  nextLevel: CefrLevel | null;
  /** True when the next level was close to mastery (>= 50% but < 70%). */
  borderline: boolean;
  scorePercent: number;
  totalQuestions: number;
  correctCount: number;
  perLevel: PlacementLevelScore[];
  perSkill: PlacementSkillScore[];
  /** Skills below 60% accuracy (only skills with at least one item). */
  weakSkills: string[];
  confidence: PlacementConfidence;
  rationale: string;
}

export function estimatePlacement(answers: PlacementAnswer[]): PlacementEstimate {
  const perLevel: PlacementLevelScore[] = CEFR_LEVELS.map((level) => {
    const items = answers.filter((a) => a.level === level);
    const correct = items.filter((a) => a.correct).length;
    const accuracy = items.length ? correct / items.length : null;
    return {
      level,
      total: items.length,
      correct,
      accuracyPercent: accuracy === null ? null : Math.round(accuracy * 100),
      mastered: accuracy !== null && accuracy >= PLACEMENT_MASTERY_THRESHOLD,
    };
  });

  const skillMap = new Map<string, { total: number; correct: number }>();
  for (const a of answers) {
    const entry = skillMap.get(a.skill) ?? { total: 0, correct: 0 };
    entry.total += 1;
    if (a.correct) entry.correct += 1;
    skillMap.set(a.skill, entry);
  }
  const perSkill: PlacementSkillScore[] = [...skillMap.entries()]
    .map(([skill, v]) => ({
      skill,
      total: v.total,
      correct: v.correct,
      accuracyPercent: Math.round((v.correct / v.total) * 100),
    }))
    .sort((a, b) => a.skill.localeCompare(b.skill));
  const weakSkills = perSkill
    .filter((s) => s.accuracyPercent < 60)
    .map((s) => s.skill);

  const totalQuestions = answers.length;
  const correctCount = answers.filter((a) => a.correct).length;
  const scorePercent = totalQuestions
    ? Math.round((correctCount / totalQuestions) * 100)
    : 0;

  const tested = perLevel.filter((l) => l.total > 0);
  if (!tested.length) {
    return {
      level: 'A0',
      recommendedStartLevel: 'A0',
      nextLevel: 'A1',
      borderline: false,
      scorePercent: 0,
      totalQuestions: 0,
      correctCount: 0,
      perLevel,
      perSkill,
      weakSkills,
      confidence: 'low',
      rationale: 'No placement answers were provided, so no level could be evidenced; starting at A0.',
    };
  }

  const lowestTested = tested[0] as PlacementLevelScore;
  let estimateIndex: number;
  if (!lowestTested.mastered) {
    estimateIndex = Math.max(0, cefrIndex(lowestTested.level) - 1);
  } else {
    estimateIndex = cefrIndex(lowestTested.level);
    for (let i = estimateIndex + 1; i < CEFR_LEVELS.length; i += 1) {
      const row = perLevel[i] as PlacementLevelScore;
      if (!row.mastered) break;
      estimateIndex = i;
    }
  }
  const level = CEFR_LEVELS[estimateIndex] as CefrLevel;
  const nextLevel = estimateIndex + 1 < CEFR_LEVELS.length
    ? (CEFR_LEVELS[estimateIndex + 1] as CefrLevel)
    : null;
  const nextRow = nextLevel ? perLevel[estimateIndex + 1] : undefined;
  const borderline = Boolean(
    nextRow && nextRow.total > 0 && !nextRow.mastered
      && (nextRow.accuracyPercent ?? 0) >= PLACEMENT_BORDERLINE_THRESHOLD * 100,
  );

  // Confidence: evidence volume, coverage of levels around the estimate,
  // and consistency (a mastered level above a failed lower level suggests
  // guessing or uneven skills and lowers confidence).
  const inversions = perLevel.some((row, i) => row.total > 0 && !row.mastered
    && perLevel.slice(i + 1).some((higher) => higher.mastered));
  const levelsTested = tested.length;
  let confidence: PlacementConfidence = 'low';
  if (totalQuestions >= 21 && levelsTested >= 5 && !inversions) confidence = 'high';
  else if (totalQuestions >= 10 && levelsTested >= 3) confidence = 'medium';
  if (inversions && confidence === 'high') confidence = 'medium';

  const rationale = !lowestTested.mastered
    ? `The lowest tested level (${lowestTested.level}) was not mastered `
      + `(${lowestTested.accuracyPercent}% < ${PLACEMENT_MASTERY_THRESHOLD * 100}%), `
      + `so the estimate is ${level}.`
    : `Mastered contiguously up to ${level}`
      + (nextLevel
        ? `; ${nextLevel} was ${nextRow && nextRow.total > 0
          ? `not yet mastered (${nextRow.accuracyPercent}%)`
          : 'not tested'}.`
        : ', the highest CEFR level.')
      + (borderline ? ` ${nextLevel} is borderline and may be reached quickly.` : '');

  return {
    level,
    recommendedStartLevel: level,
    nextLevel,
    borderline,
    scorePercent,
    totalQuestions,
    correctCount,
    perLevel,
    perSkill,
    weakSkills,
    confidence,
    rationale,
  };
}
