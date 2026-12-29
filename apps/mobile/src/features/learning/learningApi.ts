import { ApiError, api, payloadMessage } from '../../lib/api';

/**
 * Learning endpoints (contract): POST /learning/lessons/:id/complete and
 * GET /learning/next. Both need a signed-in session; a 401 is reported as
 * `needsAuth` so the UI can say "sign in to sync" instead of failing
 * silently or claiming progress was saved server-side.
 */
export interface NextLesson {
  id: string;
  title: string;
  level?: string;
  skill?: string;
  minutes?: number;
  objective?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function str(...values: unknown[]): string | undefined {
  for (const v of values) if (typeof v === 'string' && v) return v;
  return undefined;
}

/** Normalise `{lesson}`, `{nextLesson}`, `{next}`, `{data:{...}}`, or a bare lesson. */
export function normalizeNextLesson(payload: unknown): NextLesson | null {
  const root = asRecord(payload);
  if (!root) return null;
  const data = asRecord(root.data) ?? root;
  const lesson =
    asRecord(data.lesson) ?? asRecord(data.nextLesson) ?? asRecord(data.next) ?? data;
  const id = str(lesson.id, lesson.lessonId);
  const title = str(lesson.title, lesson.name);
  if (!id || !title) return null;
  return {
    id,
    title,
    level: str(lesson.level, lesson.cefrLevel),
    skill: str(lesson.skill),
    minutes: typeof lesson.minutes === 'number' ? lesson.minutes : undefined,
    objective: str(lesson.objective, lesson.description),
  };
}

export type CompleteResult =
  | { ok: true; message?: string; next: NextLesson | null }
  | { ok: false; needsAuth: boolean; message: string };

export async function completeLessonApi(lessonId: string): Promise<CompleteResult> {
  try {
    const payload = await api.post<unknown>(
      `/learning/lessons/${encodeURIComponent(lessonId)}/complete`,
    );
    // The complete response may already carry the next lesson; otherwise
    // ask GET /learning/next. A failure there does not undo completion.
    let next = normalizeNextLesson(payload);
    if (!next) {
      try {
        next = normalizeNextLesson(await api.get<unknown>('/learning/next'));
      } catch {
        next = null;
      }
    }
    return { ok: true, message: payloadMessage(payload), next };
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      return {
        ok: false,
        needsAuth: true,
        message: 'Sign in to sync lesson progress to your account.',
      };
    }
    return {
      ok: false,
      needsAuth: false,
      message:
        err instanceof ApiError
          ? `Progress was saved on this device only — sync failed: ${err.message}`
          : 'Progress was saved on this device only — sync failed.',
    };
  }
}

export async function fetchNextLesson(): Promise<NextLesson | null> {
  return normalizeNextLesson(await api.get<unknown>('/learning/next'));
}
