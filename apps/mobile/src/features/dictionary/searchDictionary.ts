import type { CefrLevel } from '@lingora/shared';
import type { DictionaryEntry } from '../../data/seed';

/** Lowercase + strip diacritics so "cafe" matches "café"-style headwords. */
export function normalizeQuery(raw: string): string {
  return raw.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Ranked local dictionary search over provided entries (seed today,
 * downloaded/SQLite entries later). Ranking: exact headword > headword
 * prefix > headword substring > definition/example match. Persian
 * definitions are searchable too. Empty query returns all entries
 * (optionally level-filtered), alphabetically.
 */
export function searchDictionary(
  entries: DictionaryEntry[],
  query: string,
  level?: CefrLevel,
): DictionaryEntry[] {
  const pool = level ? entries.filter((e) => e.level === level) : entries;
  const q = normalizeQuery(query);
  if (!q) return [...pool].sort((a, b) => a.headword.localeCompare(b.headword));

  const scored: { entry: DictionaryEntry; score: number }[] = [];
  for (const entry of pool) {
    const head = normalizeQuery(entry.headword);
    let score = -1;
    if (head === q) score = 100;
    else if (head.startsWith(q)) score = 80;
    else if (head.includes(q)) score = 60;
    else if (entry.definitionFa.includes(query.trim())) score = 50;
    else if (normalizeQuery(entry.definitionEn).includes(q)) score = 40;
    else if (entry.collocations.some((c) => normalizeQuery(c).includes(q))) score = 30;
    else if (normalizeQuery(entry.example).includes(q)) score = 20;
    if (score >= 0) scored.push({ entry, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.entry.headword.localeCompare(b.entry.headword))
    .map((s) => s.entry);
}
