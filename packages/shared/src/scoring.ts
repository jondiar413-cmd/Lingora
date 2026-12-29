export interface QuizAnswer { questionId: string; selectedOptionId: string | null; correctOptionId: string; skill?: string; }
export interface QuizResult { total: number; correct: number; scorePercent: number; bySkill: Record<string, { total: number; correct: number }>; weakSkills: string[]; }
export function scoreQuiz(answers: QuizAnswer[]): QuizResult {
  const bySkill: QuizResult['bySkill'] = {};
  let correct = 0;
  for (const a of answers) {
    const ok = a.selectedOptionId !== null && a.selectedOptionId === a.correctOptionId;
    if (ok) correct++;
    if (a.skill) { bySkill[a.skill] ??= { total: 0, correct: 0 }; bySkill[a.skill].total++; if (ok) bySkill[a.skill].correct++; }
  }
  const weakSkills = Object.entries(bySkill).filter(([, v]) => v.correct / v.total < 0.6).map(([k]) => k);
  return { total: answers.length, correct, scorePercent: answers.length ? Math.round((correct / answers.length) * 100) : 0, bySkill, weakSkills };
}
export function calculateStreak(activeDates: string[], today: string): number {
  const set = new Set(activeDates); let streak = 0; const d = new Date(today + 'T00:00:00Z');
  if (!set.has(today)) d.setUTCDate(d.getUTCDate() - 1); // streak survives until end of today
  while (set.has(d.toISOString().slice(0, 10))) { streak++; d.setUTCDate(d.getUTCDate() - 1); }
  return streak;
}
