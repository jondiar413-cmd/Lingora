import { api, unwrapList } from '../../lib/api';
import {
  asRecord, bool, num, str, tryApi, unwrapData, type ApiResult,
} from '../../lib/apiResult';
import { getLocalStore } from '../offline/localStore';

/**
 * Personal Learning Studio client.
 *
 * Server shapes (verified against apps/api/src/modules/studio, sibling
 * workstream; normalizers also accept aliases and degrade honestly):
 *   GET/POST   /studio/notes            [{id,title,body,tags,pinned,...}]
 *   PATCH/DEL  /studio/notes/:id
 *   GET/POST   /studio/decks            [{id,name,description,_count:{cards}}]
 *   POST       /studio/flashcards       {front,back,deckId?} -> card
 *   GET        /studio/flashcards?deckId=&limit=100
 *   DELETE     /studio/flashcards/:id
 *   POST       /practice/flashcards/:id/review {grade:0..5} -> card (SM-2)
 *   GET/POST   /studio/quizzes          list has _count, no questions;
 *              create questions: [{prompt,explanation,options:[{text,isCorrect}]}]
 *   GET        /studio/quizzes/:id/take questions+options, correct stripped
 *   POST       /studio/quizzes/:id/attempts {answers:[{questionId,selectedOptionId}]}
 *              -> {attemptId,correct,total,scorePercent,weakSkills,review}
 *   GET/POST   /studio/saved            kind: lesson|course|vocabulary|exam|external,
 *              create needs {kind,refId,title,note,url? (external)}
 *   DELETE     /studio/saved/:id
 *   GET        /studio/review-plan?days=7&date=YYYY-MM-DD
 *              -> {dueNow,overdue,dueToday,buckets:[{date,dueCount}],dueByDeck,...}
 *   POST       /studio/text-analyses    {text,mode} -> entry {status,
 *              feedback: StructuredFeedback|null, aiConfigured}
 *              (ai_not_configured + feedback null = honest no-AI state)
 * List payloads may be bare arrays or {data|items|results:[...]}; single
 * payloads are wrapped in {data:{...}} by the API envelope.
 * Local fallback: everything the user creates while the server is
 * unavailable (404/503/offline/401) is stored on-device via the offline
 * local store (SQLite; in-memory on web, labeled by the UI) with
 * `source:'local'` and `pendingSync:true`. Server rows are cached as a
 * read-only snapshot for offline viewing. Nothing local is ever presented
 * as server data.
 */
export type Source = 'server' | 'local';

export interface StudioNote {
  id: string; title: string; body: string; tags: string[]; pinned: boolean;
  createdAt?: string; updatedAt?: string; source: Source; pendingSync?: boolean;
}
export interface StudioCard {
  id: string; front: string; back: string; dueAt?: string; source: Source;
}
export interface StudioDeck {
  id: string; title: string; description?: string; cards: StudioCard[];
  cardCount: number; source: Source; pendingSync?: boolean;
}
export interface QuizOption { id: string; text: string }
export interface QuizQuestion {
  id: string; prompt: string; options: QuizOption[]; correctOptionId?: string;
}
export interface StudioQuiz {
  id: string; title: string; questions: QuizQuestion[];
  source: Source; pendingSync?: boolean;
}
export interface QuizResult {
  correct: number; total: number; percent: number; source: Source;
}
export interface SavedItem {
  id: string; kind: string; title: string; note?: string; refId?: string;
  createdAt?: string; source: Source; pendingSync?: boolean;
}
export interface ReviewPlanItem {
  id: string; title: string; kind: string; dueAt: string;
  estimatedMinutes?: number; deckId?: string; count?: number;
}
export interface TextAnalysis {
  source: Source;
  wordCount: number; sentenceCount?: number; avgSentenceWords?: number;
  uniqueWords?: number; longWords?: string[];
  levelEstimate?: string;
  vocabulary: { word: string; level?: string; definition?: string }[];
  suggestions: string[]; correctedText?: string;
}

/* ------------------------------------------------------------ normalizers */
function strList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

export function normalizeNote(payload: unknown, source: Source = 'server'): StudioNote | null {
  const r = unwrapData(payload) ?? asRecord(payload);
  if (!r) return null;
  const id = str(r.id); const title = str(r.title, r.name);
  if (!id || !title) return null;
  return {
    id, title, body: str(r.body, r.content, r.text) ?? '',
    tags: strList(r.tags), pinned: bool(r.pinned, r.isPinned) ?? false,
    createdAt: str(r.createdAt), updatedAt: str(r.updatedAt), source,
  };
}
export function normalizeNotes(payload: unknown): StudioNote[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.notes) ? root.notes : unwrapList<unknown>(payload);
  return list.flatMap((n) => { const v = normalizeNote(n); return v ? [v] : []; });
}

export function normalizeCard(payload: unknown, source: Source = 'server'): StudioCard | null {
  const r = unwrapData(payload) ?? asRecord(payload);
  if (!r) return null;
  const id = str(r.id);
  const front = str(r.front, r.term, r.question, r.prompt);
  const back = str(r.back, r.definition, r.answer, r.meaning);
  if (!id || !front || !back) return null;
  return { id, front, back, dueAt: str(r.dueAt, r.due, r.nextReviewAt), source };
}

export function normalizeDeck(payload: unknown, source: Source = 'server'): StudioDeck | null {
  const r = unwrapData(payload) ?? asRecord(payload);
  if (!r) return null;
  const id = str(r.id); const title = str(r.title, r.name);
  if (!id || !title) return null;
  const rawCards = Array.isArray(r.cards) ? r.cards : [];
  const cards = rawCards.flatMap((c) => {
    const v = normalizeCard(c, source); return v ? [v] : [];
  });
  return {
    id, title, description: str(r.description),
    cards, cardCount: num(r.cardCount, r.cardsCount)
      ?? num(asRecord(r._count)?.cards) ?? cards.length, source,
  };
}
export function normalizeDecks(payload: unknown): StudioDeck[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.decks) ? root.decks : unwrapList<unknown>(payload);
  return list.flatMap((d) => { const v = normalizeDeck(d); return v ? [v] : []; });
}

export function normalizeQuestion(payload: unknown): QuizQuestion | null {
  const r = asRecord(payload);
  if (!r) return null;
  const prompt = str(r.prompt, r.question, r.text);
  const rawOptions = Array.isArray(r.options) ? r.options
    : Array.isArray(r.choices) ? r.choices : [];
  const options: QuizOption[] = rawOptions.flatMap((o, i) => {
    if (typeof o === 'string') return [{ id: `opt-${i}`, text: o }];
    const rec = asRecord(o);
    const text = rec ? str(rec.text, rec.label, rec.value) : undefined;
    if (!rec || !text) return [];
    return [{ id: str(rec.id) ?? `opt-${i}`, text }];
  });
  if (!prompt || options.length < 2) return null;
  const correctIndex = num(r.correctIndex, r.correctOptionIndex);
  const flagged = rawOptions.findIndex(
    (o) => asRecord(o)?.isCorrect === true);
  const correctOptionId = str(r.correctOptionId, r.correctAnswerId, r.answerId)
    ?? (flagged >= 0 ? options[flagged]?.id : undefined)
    ?? (correctIndex !== undefined ? options[correctIndex]?.id : undefined);
  return {
    id: str(r.id) ?? `q-${prompt.slice(0, 24)}`,
    prompt, options,
    ...(correctOptionId ? { correctOptionId } : {}),
  };
}

export function normalizeQuiz(payload: unknown, source: Source = 'server'): StudioQuiz | null {
  const r = unwrapData(payload) ?? asRecord(payload);
  if (!r) return null;
  const id = str(r.id); const title = str(r.title, r.name);
  if (!id || !title) return null;
  const raw = Array.isArray(r.questions) ? r.questions : [];
  const questions = raw.flatMap((q) => {
    const v = normalizeQuestion(q); return v ? [v] : [];
  });
  return { id, title, questions, source };
}
export function normalizeQuizzes(payload: unknown): StudioQuiz[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.quizzes) ? root.quizzes
    : root && Array.isArray(root.customQuizzes) ? root.customQuizzes
    : unwrapList<unknown>(payload);
  return list.flatMap((q) => { const v = normalizeQuiz(q); return v ? [v] : []; });
}

export function normalizeSaved(payload: unknown): SavedItem[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.saved) ? root.saved
    : root && Array.isArray(root.items) && !Array.isArray(root.data) ? root.items
    : unwrapList<unknown>(payload);
  return list.flatMap((item) => {
    const r = asRecord(item);
    const id = r ? str(r.id) : undefined;
    const title = r ? str(r.title, r.name, r.headword, r.refId, r.url) : undefined;
    if (!r || !id || !title) return [];
    return [{
      id, kind: str(r.kind, r.type) ?? 'other', title,
      note: str(r.note, r.subtitle, r.description),
      refId: str(r.refId, r.referenceId), createdAt: str(r.createdAt),
      source: 'server' as const,
    }];
  });
}

export function normalizeReviewPlan(payload: unknown): ReviewPlanItem[] {
  const data = unwrapData(payload);
  // Server shape: {startDate,dueNow,overdue,dueToday,buckets,dueByDeck,...}
  if (data && Array.isArray(data.buckets)) {
    const items: ReviewPlanItem[] = [];
    const startDate = str(data.startDate) ?? new Date().toISOString().slice(0, 10);
    const overdue = num(data.overdue) ?? 0;
    if (overdue > 0) {
      items.push({
        id: 'plan-overdue', title: '', kind: 'flashcards', count: overdue,
        dueAt: `${startDate}T00:00:00.000Z`,
        estimatedMinutes: Math.max(1, Math.ceil(overdue / 5)),
      });
    }
    for (const bucket of data.buckets) {
      const b = asRecord(bucket);
      const date = b ? str(b.date) : undefined;
      const count = b ? num(b.dueCount, b.count) ?? 0 : 0;
      if (!date || count <= 0) continue;
      items.push({
        id: `plan-${date}`, title: '', kind: 'flashcards', count,
        dueAt: `${date}T12:00:00.000Z`,
        estimatedMinutes: Math.max(1, Math.ceil(count / 5)),
      });
    }
    return items.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  }
  const raw = data && Array.isArray(data.items) ? data.items
    : data && Array.isArray(data.plan) ? data.plan
    : unwrapList<unknown>(payload);
  return raw.flatMap((item) => {
    const r = asRecord(item);
    const title = r ? str(r.title, r.name, r.front) : undefined;
    const dueAt = r ? str(r.dueAt, r.due, r.scheduledFor, r.date) : undefined;
    if (!r || !title || !dueAt) return [];
    return [{
      id: str(r.id) ?? `${title}-${dueAt}`, title,
      kind: str(r.kind, r.type) ?? 'review', dueAt,
      estimatedMinutes: num(r.estimatedMinutes, r.minutes),
      deckId: str(r.deckId),
    }];
  }).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

export function normalizeTextAnalysis(payload: unknown): TextAnalysis | null {
  const data = unwrapData(payload);
  if (!data) return null;
  // Server entry: {status, feedback: StructuredFeedback|null, aiConfigured}.
  // ai_not_configured / feedback null must yield null (honest local stats).
  if (data.status === 'ai_not_configured' || data.feedback === null) {
    if (!asRecord(data.analysis)) return null;
  }
  const feedback = asRecord(data.feedback);
  const analysis = asRecord(data.analysis) ?? feedback ?? data;
  const vocabRaw = Array.isArray(analysis.vocabulary) ? analysis.vocabulary
    : Array.isArray(analysis.words) ? analysis.words : [];
  const vocabulary = vocabRaw.flatMap((v) => {
    if (typeof v === 'string') return [{ word: v }];
    const r = asRecord(v);
    const word = r ? str(r.word, r.headword, r.term) : undefined;
    if (!r || !word) return [];
    return [{ word, level: str(r.level, r.cefr), definition: str(r.definition, r.meaning, r.example) }];
  });
  const suggestions = [
    ...strList(analysis.suggestions ?? analysis.tips),
    ...(str(analysis.summary) ? [str(analysis.summary) as string] : []),
    ...strList(analysis.nextSteps),
  ];
  const levelEstimate = str(analysis.levelEstimate, analysis.estimatedLevel, analysis.level);
  const wordCount = num(analysis.wordCount, analysis.wordsCount);
  if (wordCount === undefined && !levelEstimate && vocabulary.length === 0
    && suggestions.length === 0 && !str(analysis.correctedText)) return null;
  return {
    source: 'server',
    wordCount: wordCount ?? 0,
    sentenceCount: num(analysis.sentenceCount),
    avgSentenceWords: num(analysis.avgSentenceWords, analysis.averageSentenceLength),
    uniqueWords: num(analysis.uniqueWords),
    levelEstimate, vocabulary, suggestions,
    correctedText: str(analysis.correctedText, analysis.corrected),
  };
}

export function normalizeQuizResult(payload: unknown, totalFallback: number): QuizResult | null {
  const data = unwrapData(payload);
  if (!data) return null;
  const result = asRecord(data.result) ?? asRecord(data.attempt) ?? data;
  const total = num(result.total, result.totalCount, result.questionCount) ?? totalFallback;
  const correct = num(result.correct, result.correctCount, result.score);
  const percentRaw = num(result.percent, result.scorePercent, result.percentage);
  if (total <= 0 || (correct === undefined && percentRaw === undefined)) return null;
  const percent = percentRaw !== undefined
    ? Math.round(percentRaw)
    : Math.round(((correct ?? 0) / total) * 100);
  return {
    correct: correct ?? Math.round((percent / 100) * total),
    total, percent, source: 'server',
  };
}

/* ------------------------------------------------------------ pure helpers */
export function scoreQuizLocally(
  questions: QuizQuestion[], answers: Record<string, string>,
): QuizResult | null {
  if (questions.length === 0 || questions.some((q) => !q.correctOptionId)) return null;
  const correct = questions.filter((q) => answers[q.id] === q.correctOptionId).length;
  return {
    correct, total: questions.length,
    percent: Math.round((correct / questions.length) * 100), source: 'local',
  };
}

export function validateQuizDraft(title: string, questions: QuizQuestion[]): string | null {
  if (!title.trim()) return 'title';
  const usable = questions.filter(
    (q) => q.prompt.trim() && q.options.filter((o) => o.text.trim()).length >= 2
      && q.correctOptionId,
  );
  return usable.length === 0 ? 'questions' : null;
}

/**
 * Real on-device text statistics (counts only). Deliberately produces no
 * CEFR level, corrections or definitions — those need the server/AI.
 */
export function analyzeTextLocally(text: string): TextAnalysis {
  const words = text.toLowerCase().match(/[a-z][a-z'-]*/g) ?? [];
  const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const unique = new Set(words);
  const longWords = [...unique].filter((w) => w.length >= 9).sort().slice(0, 20);
  return {
    source: 'local',
    wordCount: words.length,
    sentenceCount: sentences.length,
    avgSentenceWords: sentences.length
      ? Math.round((words.length / sentences.length) * 10) / 10 : 0,
    uniqueWords: unique.size,
    longWords, vocabulary: [], suggestions: [],
  };
}

/** Local review plan from local decks: due/overdue cards grouped by deck. */
export function buildLocalReviewPlan(decks: StudioDeck[], now = new Date()): ReviewPlanItem[] {
  const items: ReviewPlanItem[] = [];
  for (const deck of decks) {
    const due = deck.cards.filter((c) => !c.dueAt || new Date(c.dueAt) <= now);
    const upcoming = deck.cards
      .filter((c) => c.dueAt && new Date(c.dueAt) > now)
      .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''));
    if (due.length > 0) {
      items.push({
        id: `local-plan-${deck.id}-due`, title: deck.title, kind: 'flashcards',
        dueAt: now.toISOString(), count: due.length, estimatedMinutes: Math.max(1, Math.ceil(due.length / 5)),
        deckId: deck.id,
      });
    } else if (upcoming[0]?.dueAt) {
      items.push({
        id: `local-plan-${deck.id}-next`, title: deck.title, kind: 'flashcards',
        dueAt: upcoming[0].dueAt,
        estimatedMinutes: Math.max(1, Math.ceil(deck.cards.length / 5)),
        deckId: deck.id,
      });
    }
  }
  return items.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

/** Next due date after a local review grade (simple, labeled local). */
export function nextDueAt(grade: 'again' | 'good' | 'easy', now = new Date()): string {
  const days = grade === 'again' ? 0 : grade === 'good' ? 1 : 4;
  const d = new Date(now);
  if (days === 0) d.setMinutes(d.getMinutes() + 10);
  else d.setDate(d.getDate() + days);
  return d.toISOString();
}

/* ------------------------------------------------------------ local store */
interface LocalStudio {
  notes: StudioNote[]; decks: StudioDeck[]; quizzes: StudioQuiz[]; saved: SavedItem[];
}
const EMPTY_LOCAL: LocalStudio = { notes: [], decks: [], quizzes: [], saved: [] };
const META_KEY = 'studio.local.v1';

export async function loadLocalStudio(): Promise<{ data: LocalStudio; persistent: boolean }> {
  try {
    const store = await getLocalStore();
    const raw = await store.getMeta(META_KEY);
    if (!raw) return { data: EMPTY_LOCAL, persistent: store.persistent };
    const parsed = JSON.parse(raw) as Partial<LocalStudio>;
    return {
      data: {
        notes: Array.isArray(parsed.notes) ? parsed.notes : [],
        decks: Array.isArray(parsed.decks) ? parsed.decks : [],
        quizzes: Array.isArray(parsed.quizzes) ? parsed.quizzes : [],
        saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      },
      persistent: store.persistent,
    };
  } catch {
    return { data: EMPTY_LOCAL, persistent: false };
  }
}

export async function saveLocalStudio(data: LocalStudio): Promise<boolean> {
  try {
    const store = await getLocalStore();
    await store.setMeta(META_KEY, JSON.stringify(data));
    return store.persistent;
  } catch {
    return false;
  }
}

export function localId(prefix: string): string {
  return `local-${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ------------------------------------------------------------ API calls */
export const studioApi = {
  notes: (): Promise<ApiResult<StudioNote[]>> =>
    tryApi(async () => normalizeNotes(await api.get<unknown>('/studio/notes'))),
  createNote: (input: { title: string; body: string; tags: string[] }) =>
    tryApi(async () => normalizeNote(await api.post<unknown>('/studio/notes', input))),
  updateNote: (id: string, input: Partial<{ title: string; body: string; tags: string[]; pinned: boolean }>) =>
    tryApi(async () => normalizeNote(await api.patch<unknown>(`/studio/notes/${id}`, input))),
  deleteNote: (id: string) => tryApi(async () => api.delete<unknown>(`/studio/notes/${id}`)),

  decks: (): Promise<ApiResult<StudioDeck[]>> =>
    tryApi(async () => normalizeDecks(await api.get<unknown>('/studio/decks'))),
  deck: (id: string) =>
    tryApi(async () => {
      const deck = normalizeDeck(await api.get<unknown>(`/studio/decks/${id}`));
      if (!deck) return null;
      const cardsPayload = await api.get<unknown>(
        `/studio/flashcards?deckId=${encodeURIComponent(id)}&limit=100`);
      const cards = unwrapList<unknown>(cardsPayload).flatMap((c) => {
        const v = normalizeCard(c); return v ? [v] : [];
      });
      return { ...deck, cards, cardCount: Math.max(deck.cardCount, cards.length) };
    }),
  createDeck: (input: { title: string; description?: string }) =>
    tryApi(async () => normalizeDeck(await api.post<unknown>('/studio/decks', {
      name: input.title, description: input.description ?? '',
    }))),
  addCard: (deckId: string, input: { front: string; back: string }) =>
    tryApi(async () => normalizeCard(
      await api.post<unknown>('/studio/flashcards', { ...input, deckId }))),
  deleteCard: (_deckId: string, cardId: string) =>
    tryApi(async () => api.delete<unknown>(`/studio/flashcards/${cardId}`)),
  reviewCard: (_deckId: string, cardId: string, grade: 'again' | 'good' | 'easy') =>
    tryApi(async () => normalizeCard(
      await api.post<unknown>(`/practice/flashcards/${cardId}/review`, {
        grade: grade === 'again' ? 1 : grade === 'good' ? 4 : 5,
      }))),

  quizzes: (): Promise<ApiResult<StudioQuiz[]>> =>
    tryApi(async () => normalizeQuizzes(await api.get<unknown>('/studio/quizzes'))),
  createQuiz: (input: { title: string; questions: QuizQuestion[] }) =>
    tryApi(async () => normalizeQuiz(await api.post<unknown>('/studio/quizzes', {
      title: input.title,
      description: '',
      questions: input.questions.map((q) => ({
        prompt: q.prompt,
        explanation: '',
        options: q.options.map((o) => ({
          text: o.text, isCorrect: o.id === q.correctOptionId,
        })),
      })),
    }))),
  takeQuiz: (id: string) =>
    tryApi(async () => normalizeQuiz(
      await api.get<unknown>(`/studio/quizzes/${id}/take`))),
  submitQuiz: (quiz: StudioQuiz, answers: Record<string, string>) =>
    tryApi(async () => normalizeQuizResult(
      await api.post<unknown>(`/studio/quizzes/${quiz.id}/attempts`, {
        answers: Object.entries(answers).map(([questionId, selectedOptionId]) =>
          ({ questionId, selectedOptionId })),
      }),
      quiz.questions.length,
    )),

  saved: (): Promise<ApiResult<SavedItem[]>> =>
    tryApi(async () => normalizeSaved(await api.get<unknown>('/studio/saved'))),
  createSaved: (input: { kind: string; title: string; note?: string }) =>
    tryApi(async () => {
      const isUrl = /^https?:\/\//i.test(input.title.trim());
      const payload = await api.post<unknown>('/studio/saved', {
        kind: input.kind,
        refId: input.title.trim(),
        title: input.title.trim(),
        note: input.note ?? '',
        ...(input.kind === 'external' && isUrl ? { url: input.title.trim() } : {}),
      });
      const single = normalizeSaved([unwrapData(payload) ?? payload]);
      return single[0] ?? null;
    }),
  deleteSaved: (id: string) => tryApi(async () => api.delete<unknown>(`/studio/saved/${id}`)),

  reviewPlan: (): Promise<ApiResult<ReviewPlanItem[]>> =>
    tryApi(async () => normalizeReviewPlan(await api.get<unknown>(
      `/studio/review-plan?days=7&date=${new Date().toISOString().slice(0, 10)}`))),

  analyzeText: (text: string): Promise<ApiResult<TextAnalysis | null>> =>
    tryApi(async () => normalizeTextAnalysis(
      await api.post<unknown>('/studio/text-analyses', {
        text, mode: 'writing-analysis',
      }))),
};
