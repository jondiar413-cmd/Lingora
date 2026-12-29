export type SrsGrade = 0 | 1 | 2 | 3 | 4 | 5; // 0 blackout .. 5 perfect (SM-2 style)
export interface SrsState { repetitions: number; intervalDays: number; easeFactor: number; dueAt: string; }
export function initialSrs(now: Date = new Date()): SrsState {
  return { repetitions: 0, intervalDays: 0, easeFactor: 2.5, dueAt: now.toISOString() };
}
/** SM-2 spaced-repetition scheduling. Pure and unit-tested. */
export function scheduleSrs(state: SrsState, grade: SrsGrade, now: Date = new Date()): SrsState {
  let { repetitions, intervalDays, easeFactor } = state;
  if (grade < 3) { repetitions = 0; intervalDays = 1; }
  else {
    repetitions += 1;
    intervalDays = repetitions === 1 ? 1 : repetitions === 2 ? 6 : Math.round(intervalDays * easeFactor);
  }
  easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)));
  const due = new Date(now.getTime() + intervalDays * 86400000);
  return { repetitions, intervalDays, easeFactor: Math.round(easeFactor * 100) / 100, dueAt: due.toISOString() };
}
export function isDue(state: SrsState, now: Date = new Date()): boolean { return new Date(state.dueAt) <= now; }
