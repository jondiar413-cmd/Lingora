import { api, unwrapList } from '../../lib/api';
import { asRecord, bool, num, str, tryApi, unwrapData, type ApiResult } from '../../lib/apiResult';
import { seedQuiz } from '../../data/seed';
import type { Skill } from '../../store/useAppStore';

/**
 * Exam endpoints (REST /api/v1):
 *   POST  /exams/build {skill, level, topic, count, timed, durationMinutes}
 *   POST  /exams/templates/:slug/start (ielts|toefl-starter-mock-1)
 *   POST  /exams/attempts {examId}                  (when build returns an exam only)
 *   PATCH /exams/attempts/:id/answers {answers}
 *   POST  /exams/attempts/:id/submit {answers}  -> report
 *   GET   /exams/attempts/:id/report
 * When the server is unavailable the UI offers a clearly-labeled local
 * seed practice set — never presented as a server/official mock exam.
 */
export interface ExamQuestion {
  id: string; prompt: string; skill: string;
  options: { id: string; text: string }[];
  /** Present only for the local seed set / post-submit reports. */
  correctOptionId?: string; explanation?: string;
}
export interface ExamSession {
  examId: string; attemptId: string | null; title: string;
  questions: ExamQuestion[]; durationMinutes: number | null;
  source: 'server' | 'local';
}
export interface ExamReport {
  correct: number; total: number; percent: number;
  bandEstimate?: string;
  bySkill: { skill: string; correct: number; total: number }[];
  weakSkills: string[];
  explanations: {
    questionId: string; prompt: string; yourOptionId: string | null;
    correctOptionId?: string; correctText?: string; yourText?: string;
    explanation?: string; correct: boolean;
  }[];
  source: 'server' | 'local';
}
export interface BuildInput {
  skill: string; level: string; topic: string; count: number;
  timed: boolean; durationMinutes: number;
}

function normalizeQuestion(value: unknown, index: number): ExamQuestion | null {
  const r = asRecord(value);
  if (!r) return null;
  const prompt = str(r.prompt, r.question, r.text);
  if (!prompt) return null;
  const rawOptions = Array.isArray(r.options) ? r.options
    : Array.isArray(r.choices) ? r.choices : [];
  const options = rawOptions.flatMap((o, i) => {
    if (typeof o === 'string') return [{ id: String(i), text: o }];
    const rec = asRecord(o);
    const text = rec ? str(rec.text, rec.label, rec.value) : undefined;
    return text ? [{ id: str(rec?.id, rec?.value) ?? String(i), text }] : [];
  });
  if (options.length < 2) return null;
  return {
    id: str(r.id, r.questionId) ?? `q-${index}`,
    prompt, skill: str(r.skill) ?? 'grammar', options,
    correctOptionId: str(r.correctOptionId, r.correctAnswerId),
    explanation: str(r.explanation),
  };
}

export function normalizeExamSession(payload: unknown, fallbackTitle: string): ExamSession | null {
  const data = unwrapData(payload);
  if (!data) return null;
  const exam = asRecord(data.exam) ?? data;
  const attempt = asRecord(data.attempt);
  const rawQuestions = Array.isArray(exam.questions) ? exam.questions
    : Array.isArray(data.questions) ? data.questions
    : unwrapList<unknown>(payload);
  const questions = rawQuestions
    .map((q, i) => normalizeQuestion(q, i))
    .filter((q): q is ExamQuestion => q !== null);
  if (questions.length === 0) return null;
  return {
    examId: str(exam.id, exam.examId, data.examId) ?? 'exam',
    attemptId: str(attempt?.id, data.attemptId, exam.attemptId) ?? null,
    title: str(exam.title, data.title) ?? fallbackTitle,
    questions,
    durationMinutes: num(exam.durationMinutes, data.durationMinutes) ?? null,
    source: 'server',
  };
}

/** Labeled local fallback built from bundled seed questions. */
export function localExamSession(input: BuildInput): ExamSession {
  const pool = seedQuiz.filter((q) => input.skill === 'mixed' || q.skill === input.skill);
  const source = (pool.length > 0 ? pool : seedQuiz).slice(0, Math.max(1, input.count));
  return {
    examId: 'local-seed', attemptId: null,
    title: `Local practice · ${input.level}`,
    questions: source.map((q) => ({
      id: q.id, prompt: q.prompt, skill: q.skill, options: q.options,
      correctOptionId: q.correctOptionId, explanation: q.explanation,
    })),
    durationMinutes: input.timed ? input.durationMinutes : null,
    source: 'local',
  };
}

/** Pure local scoring (also used to explain server questions offline). */
export function scoreLocally(
  questions: ExamQuestion[], answers: Record<string, string>,
): ExamReport {
  const bySkillMap = new Map<string, { skill: string; correct: number; total: number }>();
  let correct = 0;
  const explanations = questions.map((q) => {
    const yourOptionId = answers[q.id] ?? null;
    const isCorrect = yourOptionId !== null && yourOptionId === q.correctOptionId;
    if (isCorrect) correct += 1;
    const entry = bySkillMap.get(q.skill) ?? { skill: q.skill, correct: 0, total: 0 };
    entry.total += 1;
    if (isCorrect) entry.correct += 1;
    bySkillMap.set(q.skill, entry);
    return {
      questionId: q.id, prompt: q.prompt, yourOptionId,
      correctOptionId: q.correctOptionId,
      correctText: q.options.find((o) => o.id === q.correctOptionId)?.text,
      yourText: q.options.find((o) => o.id === yourOptionId)?.text,
      explanation: q.explanation, correct: isCorrect,
    };
  });
  const bySkill = [...bySkillMap.values()];
  return {
    correct, total: questions.length,
    percent: questions.length ? Math.round((correct / questions.length) * 100) : 0,
    bySkill,
    weakSkills: bySkill.filter((s) => s.total > 0 && s.correct / s.total < 0.7).map((s) => s.skill),
    explanations, source: 'local',
  };
}

export function normalizeReport(
  payload: unknown, questions: ExamQuestion[], answers: Record<string, string>,
): ExamReport {
  const data = unwrapData(payload) ?? {};
  const report = asRecord(data.report) ?? data;
  const local = scoreLocally(questions, answers);
  const correct = num(report.correct, report.correctCount, report.score) ?? local.correct;
  const total = num(report.total, report.totalQuestions) ?? local.total;
  const rawBySkill = Array.isArray(report.bySkill) ? report.bySkill : null;
  const bySkill = rawBySkill
    ? rawBySkill.flatMap((item) => {
        const r = asRecord(item);
        const skill = r ? str(r.skill) : undefined;
        if (!r || !skill) return [];
        return [{ skill, correct: num(r.correct) ?? 0, total: num(r.total) ?? 0 }];
      })
    : local.bySkill;
  const weak = Array.isArray(report.weakSkills)
    ? report.weakSkills.filter((s): s is string => typeof s === 'string')
    : bySkill.filter((s) => s.total > 0 && s.correct / s.total < 0.7).map((s) => s.skill);
  const rawExpl = Array.isArray(report.explanations) ? report.explanations
    : Array.isArray(report.results) ? report.results : null;
  const explanations = rawExpl
    ? questions.map((q, i) => {
        const r = asRecord(rawExpl[i]) ?? {};
        const correctOptionId = str(r.correctOptionId, r.correctAnswerId) ?? q.correctOptionId;
        const yourOptionId = str(r.yourOptionId, r.selectedOptionId) ?? answers[q.id] ?? null;
        return {
          questionId: q.id, prompt: q.prompt, yourOptionId, correctOptionId,
          correctText: str(r.correctText) ?? q.options.find((o) => o.id === correctOptionId)?.text,
          yourText: q.options.find((o) => o.id === yourOptionId)?.text,
          explanation: str(r.explanation) ?? q.explanation,
          correct: bool(r.correct) ?? (yourOptionId !== null && yourOptionId === correctOptionId),
        };
      })
    : local.explanations;
  const band = report.bandEstimate ?? report.band ?? report.estimatedScore;
  return {
    correct, total,
    percent: num(report.percent, report.scorePercent) ??
      (total ? Math.round((correct / total) * 100) : 0),
    bandEstimate: typeof band === 'string' || typeof band === 'number' ? String(band) : undefined,
    bySkill, weakSkills: weak, explanations, source: 'server',
  };
}

const enc = encodeURIComponent;
export const examApi = {
  build: (input: BuildInput): Promise<ApiResult<ExamSession | null>> =>
    tryApi(async () => normalizeExamSession(
      await api.post<unknown>('/exams/build', {
        skill: input.skill, level: input.level,
        topic: input.topic.trim() || undefined, count: input.count,
        timed: input.timed,
        durationMinutes: input.timed ? input.durationMinutes : undefined,
      }), 'Exam')),
  mock: (examType: 'ielts' | 'toefl'): Promise<ApiResult<ExamSession | null>> =>
    tryApi(async () => normalizeExamSession(
      await api.post<unknown>(`/exams/templates/${examType}-starter-mock-1/start`),
      examType === 'ielts' ? 'IELTS mock' : 'TOEFL mock')),
  startAttempt: (examId: string): Promise<ApiResult<string | null>> =>
    tryApi(async () => {
      const data = unwrapData(await api.post<unknown>(`/exams/${enc(examId)}/start`)) ?? {};
      const attempt = asRecord(data.attempt) ?? data;
      return str(attempt.id, data.attemptId) ?? null;
    }),
  autosave: (attemptId: string, answers: Record<string, string>) =>
    tryApi(() => api.patch<unknown>(`/exams/attempts/${enc(attemptId)}/answers`, { answers })),
  submit: (
    attemptId: string, answers: Record<string, string>,
    questions: ExamQuestion[],
  ): Promise<ApiResult<ExamReport>> =>
    tryApi(async () => normalizeReport(
      await api.post<unknown>(`/exams/attempts/${enc(attemptId)}/submit`, { answers }),
      questions, answers)),
  report: (
    attemptId: string, questions: ExamQuestion[], answers: Record<string, string>,
  ): Promise<ApiResult<ExamReport>> =>
    tryApi(async () => normalizeReport(
      await api.get<unknown>(`/exams/attempts/${enc(attemptId)}/report`), questions, answers)),
};

export const EXAM_SKILLS: (Skill | 'mixed')[] = [
  'mixed', 'grammar', 'vocabulary', 'listening', 'reading', 'speaking', 'writing',
];
