/**
 * Offline-sync conflict resolution: last-writer-wins per entity.
 *
 * Ordering, strongest first:
 *  1. `version` (monotonic per entity) when both sides carry one and differ;
 *  2. effective timestamp (`deletedAt` for tombstones, else `updatedAt`);
 *  3. on an exact tie a delete beats an upsert (a tombstone must not be
 *     resurrected by an equally-old copy), otherwise the remote (server)
 *     record wins as the authoritative copy.
 * An upsert strictly newer than a delete wins, so intentional re-creation
 * after deletion works.
 */

export interface SyncRecord<TData = unknown> {
  entityType: string;
  entityId: string;
  /** Monotonic per-entity version, when the store tracks one. */
  version?: number | null;
  updatedAt: Date | string | number;
  deleted?: boolean;
  deletedAt?: Date | string | number | null;
  data?: TData | null;
}

export interface SyncQueueItem<TData = unknown> extends SyncRecord<TData> {
  operation?: 'upsert' | 'delete';
  queuedAt?: Date | string | number;
  attempts?: number;
}

export type ConflictReason = 'version' | 'updated-at' | 'delete' | 'tie';

export interface SyncConflictResolution<TData = unknown> {
  winner: 'local' | 'remote';
  record: SyncRecord<TData>;
  reason: ConflictReason;
}

function toTime(value: Date | string | number | null | undefined): number {
  if (value == null) return Number.NEGATIVE_INFINITY;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

function isDelete(record: SyncRecord): boolean {
  return record.deleted === true || record.deletedAt != null
    || (record as SyncQueueItem).operation === 'delete';
}

function effectiveTime(record: SyncRecord): number {
  return isDelete(record) && record.deletedAt != null
    ? toTime(record.deletedAt)
    : toTime(record.updatedAt);
}

/**
 * Compare two records for the same entity. Positive when `a` wins over
 * `b`, negative when `b` wins, 0 on an exact tie (same version, timestamp
 * and delete-ness) — callers then apply their own authority rule.
 */
export function compareSyncRecords<TData>(
  a: SyncRecord<TData>,
  b: SyncRecord<TData>,
): number {
  if (a.version != null && b.version != null && a.version !== b.version) {
    return a.version > b.version ? 1 : -1;
  }
  const timeA = effectiveTime(a);
  const timeB = effectiveTime(b);
  if (timeA !== timeB) return timeA > timeB ? 1 : -1;
  const deleteA = isDelete(a);
  const deleteB = isDelete(b);
  if (deleteA !== deleteB) return deleteA ? 1 : -1;
  return 0;
}

/** Resolve a local-vs-remote conflict for one entity (last writer wins). */
export function resolveConflict<TData>(
  local: SyncRecord<TData>,
  remote: SyncRecord<TData>,
): SyncConflictResolution<TData> {
  const comparison = compareSyncRecords(local, remote);
  if (comparison === 0) return { winner: 'remote', record: remote, reason: 'tie' };
  const winner = comparison > 0 ? 'local' : 'remote';
  const record = comparison > 0 ? local : remote;
  const loser = comparison > 0 ? remote : local;
  let reason: ConflictReason = 'updated-at';
  if (local.version != null && remote.version != null && local.version !== remote.version) {
    reason = 'version';
  } else if (isDelete(record) && !isDelete(loser)
    && effectiveTime(record) === effectiveTime(loser)) {
    reason = 'delete';
  }
  return { winner, record, reason };
}

/**
 * Dedupe a sync queue by entity (`entityType:entityId`), keeping the
 * winning (latest) item per entity. Output order follows each entity's
 * first appearance in the queue, so flushing stays stable.
 */
export function mergeSyncQueue<TData>(
  queue: readonly SyncQueueItem<TData>[],
): SyncQueueItem<TData>[] {
  const byEntity = new Map<string, SyncQueueItem<TData>>();
  for (const item of queue) {
    const key = `${item.entityType}:${item.entityId}`;
    const existing = byEntity.get(key);
    if (!existing || compareSyncRecords(item, existing) >= 0) {
      byEntity.set(key, item);
    }
  }
  return [...byEntity.values()];
}

/** Merge two queues (e.g. pending local + incoming remote) into one. */
export function mergeSyncQueues<TData>(
  local: readonly SyncQueueItem<TData>[],
  remote: readonly SyncQueueItem<TData>[],
): SyncQueueItem<TData>[] {
  return mergeSyncQueue([...local, ...remote]);
}

export interface RetryBackoffOptions {
  /** Delay for attempt 0. Default 1000ms. */
  baseMs?: number;
  /** Upper bound for any single delay. Default 60000ms. */
  maxMs?: number;
  /** Growth factor per attempt. Default 2. */
  factor?: number;
  /**
   * Symmetric jitter as a fraction of the delay (0-1), applied using
   * `randomValue` so the helper stays pure and testable. Default 0.
   */
  jitterRatio?: number;
  /** Caller-supplied randomness in [0, 1). Default 0.5 (no shift). */
  randomValue?: number;
}

/** Exponential-backoff delay before retry `attempt` (0-based). */
export function retryBackoffMs(attempt: number, options: RetryBackoffOptions = {}): number {
  const { baseMs = 1000, maxMs = 60_000, factor = 2, jitterRatio = 0, randomValue = 0.5 } = options;
  const exponent = Math.max(0, Math.floor(attempt) || 0);
  const delay = Math.min(maxMs, baseMs * Math.pow(factor, exponent));
  if (jitterRatio <= 0) return Math.round(delay);
  const jitter = delay * Math.min(1, jitterRatio) * (randomValue * 2 - 1);
  return Math.max(0, Math.round(Math.min(maxMs, delay + jitter)));
}

/** The first `attempts` backoff delays, e.g. for scheduling a retry loop. */
export function retryBackoffSchedule(
  attempts: number,
  options: RetryBackoffOptions = {},
): number[] {
  return Array.from(
    { length: Math.max(0, Math.floor(attempts) || 0) },
    (_, attempt) => retryBackoffMs(attempt, options),
  );
}
