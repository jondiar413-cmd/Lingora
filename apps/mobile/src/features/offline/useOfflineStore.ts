import { create } from 'zustand';
import {
  dueOperations, enqueue, makeOperation, markFailed, markSucceeded,
  retryFailed, type SyncOperation, type SyncOpType,
} from './queue';
import { getLocalStore, type Completion, type DownloadItem } from './localStore';
import { pullChanges, pushOperations } from './syncApi';
import type { UnavailableReason } from '../../lib/apiResult';

export type SyncPhase = 'idle' | 'syncing' | 'unavailable' | 'error';

interface OfflineState {
  hydrated: boolean;
  persistent: boolean;
  queue: SyncOperation[];
  downloads: DownloadItem[];
  completions: Completion[];
  phase: SyncPhase;
  lastSyncAt: number | null;
  lastErrorReason: UnavailableReason | null;
  hydrate: () => Promise<void>;
  enqueueOp: (
    type: SyncOpType, payload: Record<string, unknown>,
    opts?: { coalesceKey?: string; completion?: Omit<Completion, 'completedAt'> },
  ) => Promise<void>;
  addDownload: (item: DownloadItem) => Promise<void>;
  removeDownload: (id: string) => Promise<void>;
  syncNow: () => Promise<void>;
  retryAll: () => Promise<void>;
}

/**
 * Offline state: queue + downloads + completions persisted via the local
 * store (SQLite on device, honest in-memory fallback on web). Sync pushes
 * due ops, then pulls; failures keep ops queued with backoff (queue.ts).
 */
export const useOfflineStore = create<OfflineState>()((set, get) => {
  const persistQueue = async (queue: SyncOperation[]) => {
    set({ queue });
    const store = await getLocalStore();
    await store.saveQueue(queue).catch(() => undefined);
  };

  return {
    hydrated: false,
    persistent: false,
    queue: [],
    downloads: [],
    completions: [],
    phase: 'idle',
    lastSyncAt: null,
    lastErrorReason: null,

    hydrate: async () => {
      if (get().hydrated) return;
      const store = await getLocalStore();
      const [queue, downloads, completions, lastSync] = await Promise.all([
        store.loadQueue().catch(() => []),
        store.listDownloads().catch(() => []),
        store.listCompletions().catch(() => []),
        store.getMeta('lastSyncAt').catch(() => null),
      ]);
      set({
        hydrated: true, persistent: store.persistent, queue, downloads, completions,
        lastSyncAt: lastSync ? Number(lastSync) || null : null,
      });
    },

    enqueueOp: async (type, payload, opts) => {
      await get().hydrate();
      const op = makeOperation(type, payload, { coalesceKey: opts?.coalesceKey });
      await persistQueue(enqueue(get().queue, op));
      if (opts?.completion) {
        const completion: Completion = { ...opts.completion, completedAt: Date.now() };
        const store = await getLocalStore();
        await store.addCompletion(completion).catch(() => undefined);
        set({ completions: [completion, ...get().completions.filter((c) => c.id !== completion.id)] });
      }
    },

    addDownload: async (item) => {
      await get().hydrate();
      const store = await getLocalStore();
      await store.putDownload(item).catch(() => undefined);
      set({ downloads: [item, ...get().downloads.filter((d) => d.id !== item.id)] });
    },

    removeDownload: async (id) => {
      const store = await getLocalStore();
      await store.removeDownload(id).catch(() => undefined);
      set({ downloads: get().downloads.filter((d) => d.id !== id) });
    },

    syncNow: async () => {
      await get().hydrate();
      if (get().phase === 'syncing') return;
      set({ phase: 'syncing', lastErrorReason: null });
      const due = dueOperations(get().queue);
      if (due.length > 0) {
        const pushed = await pushOperations(due);
        if (pushed.status === 'unavailable') {
          // 404/503 = sync not configured yet: keep ops queued untouched
          // (no attempt burn) and say so. Network/other = backoff retry.
          if (pushed.reason === 'notConfigured' || pushed.reason === 'needsAuth') {
            set({ phase: 'unavailable', lastErrorReason: pushed.reason });
          } else {
            await persistQueue(markFailed(get().queue, due.map((o) => o.id), pushed.message));
            set({ phase: 'error', lastErrorReason: pushed.reason });
          }
          return;
        }
        let queue = markSucceeded(get().queue, pushed.data.acceptedIds);
        if (pushed.data.rejectedIds.length > 0) {
          queue = markFailed(queue, pushed.data.rejectedIds, 'Rejected by server');
        }
        await persistQueue(queue);
      }
      const store = await getLocalStore();
      const cursor = await store.getMeta('pullCursor').catch(() => null);
      const pulled = await pullChanges(cursor);
      if (pulled.status === 'unavailable') {
        set({
          phase: pulled.reason === 'notConfigured' || pulled.reason === 'needsAuth'
            ? 'unavailable' : 'error',
          lastErrorReason: pulled.reason,
        });
        return;
      }
      if (pulled.data.cursor) await store.setMeta('pullCursor', pulled.data.cursor).catch(() => undefined);
      const now = Date.now();
      await store.setMeta('lastSyncAt', String(now)).catch(() => undefined);
      set({ phase: 'idle', lastSyncAt: now, lastErrorReason: null });
    },

    retryAll: async () => {
      await persistQueue(retryFailed(get().queue));
      await get().syncNow();
    },
  };
});
