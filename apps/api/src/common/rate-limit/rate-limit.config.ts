/**
 * Rate limiting via @nestjs/throttler (in-memory store).
 * HONEST LIMIT: the default store is per-process, so limits multiply by the
 * number of API instances and reset on restart. Before scaling horizontally,
 * switch to the Redis storage (@nest-lab/throttler-storage-redis or similar)
 * using REDIS_URL, and put auth/AI endpoints behind stricter per-IP + per-user
 * limits at the edge as well.
 */
export const RATE_LIMIT = { ttlMs: 60_000, limit: 120 } as const;
export const AUTH_RATE_LIMIT = { ttlMs: 60_000, limit: 10 } as const;
export const AI_RATE_LIMIT = { ttlMs: 60_000, limit: 30 } as const;
export const COMMUNITY_RATE_LIMIT = { ttlMs: 60_000, limit: 30 } as const;
export const MESSAGE_RATE_LIMIT = { ttlMs: 60_000, limit: 20 } as const;
export const BILLING_RATE_LIMIT = { ttlMs: 60_000, limit: 10 } as const;
