jest.mock('../../../lib/api', () => ({
  api: { get: jest.fn() },
  unwrapList: (payload: unknown) => {
    if (Array.isArray(payload)) return payload;
    const root = payload as Record<string, unknown> | null;
    if (root && Array.isArray(root.data)) return root.data;
    if (root && Array.isArray(root.items)) return root.items;
    return [];
  },
}));

import { api } from '../../../lib/api';
import {
  SKILL_ROUTES, fetchRecommendations, localRecommendations,
  normalizeRecommendations,
} from '../recommendations';
import type { Skill } from '../../../store/useAppStore';

const progress: Record<Skill, number> = {
  grammar: 0.45, vocabulary: 0.6, listening: 0.3,
  reading: 0.52, speaking: 0.25, writing: 0.38,
};

describe('localRecommendations fallback', () => {
  it('returns weakest skills first with screen routes', () => {
    const items = localRecommendations(progress);
    expect(items.map((i) => i.skill)).toEqual(['speaking', 'listening', 'writing']);
    expect(items.map((i) => i.route)).toEqual(['/speaking', '/listening', '/writing']);
  });

  it('maps every skill to a known route', () => {
    for (const route of Object.values(SKILL_ROUTES)) {
      expect(route.startsWith('/')).toBe(true);
    }
    expect(localRecommendations(progress, 0)).toEqual([]);
  });
});

describe('normalizeRecommendations', () => {
  it('accepts arrays and {recommendations:[...]} envelopes', () => {
    const fromArray = normalizeRecommendations([
      { id: 'r1', skill: 'grammar', title: 'Past simple', reason: 'Weak tense use' },
    ]);
    expect(fromArray).toEqual([
      { id: 'r1', skill: 'grammar', title: 'Past simple', reason: 'Weak tense use', route: '/tutors' },
    ]);
    const fromEnvelope = normalizeRecommendations({
      recommendations: [{ skill: 'listening', route: '/listening' }],
    });
    expect(fromEnvelope[0].route).toBe('/listening');
    expect(fromEnvelope[0].skill).toBe('listening');
  });

  it('drops unknown routes/skills instead of navigating nowhere', () => {
    expect(normalizeRecommendations([{ skill: 'cooking', route: '/kitchen' }])).toEqual([]);
    expect(normalizeRecommendations(null)).toEqual([]);
    // Unknown route with a known skill falls back to the skill route.
    expect(normalizeRecommendations([{ skill: 'writing', route: '/evil' }])[0].route)
      .toBe('/writing');
  });
});

describe('fetchRecommendations', () => {
  it('uses the API when it returns items', async () => {
    (api.get as jest.Mock).mockResolvedValueOnce([{ skill: 'vocabulary' }]);
    const result = await fetchRecommendations(progress);
    expect(result.source).toBe('api');
    expect(result.items[0].route).toBe('/dictionary');
  });

  it('falls back to labeled local recommendations on failure/empty', async () => {
    (api.get as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    const offline = await fetchRecommendations(progress);
    expect(offline.source).toBe('local');
    expect(offline.items[0].skill).toBe('speaking');

    (api.get as jest.Mock).mockResolvedValueOnce([]);
    const empty = await fetchRecommendations(progress);
    expect(empty.source).toBe('local');
  });
});
