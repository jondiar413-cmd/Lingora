import { api, unwrapList } from '../../lib/api';
import type { Skill } from '../../store/useAppStore';

/**
 * Weakness-based practice recommendations. Tries GET /practice/recommendations
 * first; on any failure falls back to the on-device skillProgress (lowest
 * skills first) and the UI labels that as a local/offline recommendation.
 */
export interface Recommendation {
  id: string;
  skill: Skill | null;
  title: string | null;
  reason: string | null;
  route: string;
}

export const SKILL_ROUTES: Record<Skill, string> = {
  grammar: '/tutors',
  vocabulary: '/dictionary',
  listening: '/listening',
  reading: '/learn',
  speaking: '/speaking',
  writing: '/writing',
};

const SKILLS = Object.keys(SKILL_ROUTES) as Skill[];

function asSkill(value: unknown): Skill | null {
  return typeof value === 'string' && SKILLS.includes(value as Skill)
    ? (value as Skill)
    : null;
}

const KNOWN_ROUTES = new Set([
  '/tutors', '/dictionary', '/listening', '/speaking', '/writing', '/learn', '/practice',
]);

/** Normalise an unknown API payload into recommendations (pure, tested). */
export function normalizeRecommendations(payload: unknown): Recommendation[] {
  const root = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? (payload as Record<string, unknown>)
    : null;
  const list = root && Array.isArray(root.recommendations)
    ? (root.recommendations as unknown[])
    : unwrapList<unknown>(payload);
  const out: Recommendation[] = [];
  list.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const skill = asSkill(rec.skill);
    const routeBase = typeof rec.route === 'string' ? rec.route.split('?')[0] : null;
    const route = routeBase && KNOWN_ROUTES.has(routeBase)
      ? routeBase
      : skill
        ? SKILL_ROUTES[skill]
        : null;
    if (!route) return;
    out.push({
      id: typeof rec.id === 'string' && rec.id ? rec.id : `rec-${index}`,
      skill,
      title: typeof rec.title === 'string' && rec.title ? rec.title : null,
      reason: typeof rec.reason === 'string' && rec.reason ? rec.reason : null,
      route,
    });
  });
  return out;
}

/** Local fallback: weakest skills first (pure, tested). */
export function localRecommendations(
  skillProgress: Record<Skill, number>,
  count = 3,
): Recommendation[] {
  return [...SKILLS]
    .sort((a, b) => (skillProgress[a] ?? 0) - (skillProgress[b] ?? 0))
    .slice(0, Math.max(0, count))
    .map((skill) => ({
      id: `local-${skill}`,
      skill,
      title: null,
      reason: null,
      route: SKILL_ROUTES[skill],
    }));
}

export type RecommendationSource = 'api' | 'local';

export async function fetchRecommendations(
  skillProgress: Record<Skill, number>,
): Promise<{ source: RecommendationSource; items: Recommendation[] }> {
  try {
    const items = normalizeRecommendations(await api.get<unknown>('/practice/recommendations'));
    if (items.length > 0) return { source: 'api', items };
  } catch {
    // Offline / endpoint not live yet: fall through to the labeled local set.
  }
  return { source: 'local', items: localRecommendations(skillProgress) };
}
