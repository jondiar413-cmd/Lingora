/**
 * Pure outbound sync-queue logic (no React Native / SQLite imports, so it
 * is unit-testable in plain Jest). The SQLite layer persists the queue;
 * this module owns ordering, de-duplication/coalescing, retry backoff and
 * dead-letter rules.
 *
 * Operation types mirror what the backend sync push accepts:
 *   POST /api/v1/sync/push { operations: [{ id, type, payload, createdAt }] }
 * The `id` is a client-generated idempotency key: re-sending the same op
 * after a crash must be safe server-side.
 */
export type SyncOpType =
  | 'flashcard.review'
  | 'exercise.complete'
  | 'lesson.complete'
  | 'exam.autosave'
  | 'exam.submit'
  | 'progress.minutes';

export type SyncOpStatus = 'pending' | 'failed' | 'dead';

export interface SyncOperation {
  id: string;
  type: SyncOpType;
  payload: Record<string, unknown>;
  createdAt: number;
  attempts: number;
  nextAttemptAt: number;
  status: SyncOpStatus;
  lastError?: string;
  /** Ops with the same coalesceKey replace each other while still pending
   *  (e.g. exam autosave: only the newest answers matter). */
  coalesceKey?: string;
}

export const MAX_ATTEMPTS = 5;
export const BASE_BACKOFF_MS = 5_000;
export const MAX_BACKOFF_MS = 5 * 60_000;

let counter = 0;
export function newOpId(now = Date.now()): string {
  counter += 1;
  return `op-${now.toString(36)}-${counter.toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** Exponential backoff with a cap: 5s, 10s, 20s, 40s, … ≤ 5min. */
export function backoffMs(attempts: number): number {
  if (attempts <= 0) return 0;
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** (attempts - 1));
}

export function makeOperation(
  type: SyncOpType,
  payload: Record<string, unknown>,
  opts: { id?: string; now?: number; coalesceKey?: string } = {},
): SyncOperation {
  const now = opts.now ?? Date.now();
  return {
    id: opts.id ?? newOpId(now),
    type, payload,
    createdAt: now, attempts: 0, nextAttemptAt: now,
    status: 'pending', coalesceKey: opts.coalesceKey,
  };
}

/**
 * Add an op. Same id = idempotent no-op (returns queue unchanged).
 * Same coalesceKey on a still-pending op replaces its payload/createdAt
 * (keeping the original id so the server sees one op).
 */
export function enqueue(queue: SyncOperation[], op: SyncOperation): SyncOperation[] {
  if (queue.some((o) => o.id === op.id)) return queue;
  if (op.coalesceKey) {
    const idx = queue.findIndex((o) => o.coalesceKey === op.coalesceKey && o.status === 'pending');
    if (idx >= 0) {
      const next = [...queue];
      next[idx] = { ...queue[idx], payload: op.payload, createdAt: op.createdAt, nextAttemptAt: op.nextAttemptAt };
      return next;
    }
  }
  return [...queue, op];
}

/** Ops ready to send now, oldest first. Dead ops never auto-retry. */
export function dueOperations(queue: SyncOperation[], now = Date.now()): SyncOperation[] {
  return queue
    .filter((o) => o.status !== 'dead' && o.nextAttemptAt <= now)
    .sort((a, b) => a.createdAt - b.createdAt);
}

export function markSucceeded(queue: SyncOperation[], ids: string[]): SyncOperation[] {
  const done = new Set(ids);
  return queue.filter((o) => !done.has(o.id));
}

/** Record a failed push: bump attempts, schedule backoff, dead-letter at MAX. */
export function markFailed(
  queue: SyncOperation[], ids: string[], error: string, now = Date.now(),
): SyncOperation[] {
  const failed = new Set(ids);
  return queue.map((o) => {
    if (!failed.has(o.id)) return o;
    const attempts = o.attempts + 1;
    return {
      ...o,
      attempts,
      lastError: error,
      status: attempts >= MAX_ATTEMPTS ? 'dead' as const : 'failed' as const,
      nextAttemptAt: now + backoffMs(attempts),
    };
  });
}

/** Manual retry: failed/dead ops become due immediately, attempts reset. */
export function retryFailed(queue: SyncOperation[], now = Date.now()): SyncOperation[] {
  return queue.map((o) =>
    o.status === 'pending' ? o : { ...o, status: 'pending' as const, attempts: 0, nextAttemptAt: now, lastError: undefined },
  );
}

export interface QueueSummary { pending: number; failed: number; dead: number; total: number }
export function summarize(queue: SyncOperation[]): QueueSummary {
  return {
    pending: queue.filter((o) => o.status === 'pending').length,
    failed: queue.filter((o) => o.status === 'failed').length,
    dead: queue.filter((o) => o.status === 'dead').length,
    total: queue.length,
  };
}

export function serializeQueue(queue: SyncOperation[]): string {
  return JSON.stringify(queue);
}

const OP_TYPES: SyncOpType[] = [
  'flashcard.review', 'exercise.complete', 'lesson.complete',
  'exam.autosave', 'exam.submit', 'progress.minutes',
];

/** Parse a persisted queue, dropping malformed entries instead of crashing. */
export function deserializeQueue(raw: string | null | undefined): SyncOperation[] {
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const out: SyncOperation[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || !OP_TYPES.includes(r.type as SyncOpType)) continue;
    if (!r.payload || typeof r.payload !== 'object' || Array.isArray(r.payload)) continue;
    out.push({
      id: r.id,
      type: r.type as SyncOpType,
      payload: r.payload as Record<string, unknown>,
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : 0,
      attempts: typeof r.attempts === 'number' ? r.attempts : 0,
      nextAttemptAt: typeof r.nextAttemptAt === 'number' ? r.nextAttemptAt : 0,
      status: r.status === 'failed' || r.status === 'dead' ? r.status : 'pending',
      lastError: typeof r.lastError === 'string' ? r.lastError : undefined,
      coalesceKey: typeof r.coalesceKey === 'string' ? r.coalesceKey : undefined,
    });
  }
  return out;
}
