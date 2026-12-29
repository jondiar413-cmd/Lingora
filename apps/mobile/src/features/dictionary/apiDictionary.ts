import type { CefrLevel } from '@lingora/shared';
import { ApiError, api, unwrapList } from '../../lib/api';
import type { DictionaryEntry } from '../../data/seed';

/**
 * Dictionary API wiring: GET /dictionary/search?q=… and
 * POST /dictionary/:id/save. Field names are normalised defensively
 * (headword|word, phonetic|ipa, level|cefrLevel, definitionEn|definition,
 * definitionFa|translationFa, example|exampleEn) so minor API naming
 * differences do not blank the screen.
 */
function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function str(...values: unknown[]): string {
  for (const v of values) if (typeof v === 'string' && v) return v;
  return '';
}

export function normalizeDictionaryEntry(raw: unknown): DictionaryEntry | null {
  const r = asRecord(raw);
  if (!r) return null;
  const headword = str(r.headword, r.word, r.term);
  const id = str(r.id, r._id) || headword;
  if (!headword || !id) return null;
  const collocationsRaw = Array.isArray(r.collocations) ? r.collocations : [];
  const examplesRaw = Array.isArray(r.examples) ? r.examples : [];
  const firstExample = asRecord(examplesRaw[0]);
  return {
    id,
    headword,
    phonetic: str(r.phonetic, r.ipa, r.pronunciation),
    partOfSpeech: str(r.partOfSpeech, r.pos),
    level: (str(r.level, r.cefrLevel, r.cefr) || 'A1') as CefrLevel,
    definitionEn: str(r.definitionEn, r.definition, r.meaningEn),
    definitionFa: str(r.definitionFa, r.translationFa, r.meaningFa, r.translation),
    example: str(r.example, r.exampleEn, firstExample?.en, firstExample?.text),
    collocations: collocationsRaw
      .map((c) => (typeof c === 'string' ? c : str(asRecord(c)?.text, asRecord(c)?.phrase)))
      .filter(Boolean),
  };
}

export async function searchDictionaryApi(query: string): Promise<DictionaryEntry[]> {
  const payload = await api.get<unknown>(
    `/dictionary/search?q=${encodeURIComponent(query.trim())}`,
    { auth: false },
  );
  return unwrapList<unknown>(payload)
    .map(normalizeDictionaryEntry)
    .filter((e): e is DictionaryEntry => e !== null);
}

export type SaveResult = { ok: true } | { ok: false; message: string; needsAuth: boolean };

/** POST /dictionary/:id/save — requires a signed-in session. */
export async function saveDictionaryEntry(id: string): Promise<SaveResult> {
  try {
    await api.post<unknown>(`/dictionary/${encodeURIComponent(id)}/save`);
    return { ok: true };
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      return {
        ok: false,
        needsAuth: true,
        message: 'Sign in to save words to your vocabulary list.',
      };
    }
    return {
      ok: false,
      needsAuth: false,
      message:
        err instanceof ApiError
          ? `Could not save this word: ${err.message}`
          : 'Could not save this word. Please try again.',
    };
  }
}
