import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { deserializeQueue, serializeQueue, type SyncOperation } from './queue';

/**
 * On-device store backed by expo-sqlite (SDK 52 / expo-sqlite ~15, already
 * a dependency + config plugin). Tables:
 *   downloads(id, kind, title, payload, downloaded_at)
 *   sync_queue(id, payload)          -- one row per queued operation (JSON)
 *   completions(id, kind, payload, completed_at)
 *   meta(key, value)                 -- e.g. lastSyncAt, pull cursor
 *
 * Honest degradation: on web (and if SQLite fails to open) we fall back to
 * an in-memory store and report `persistent: false` so the UI can say
 * downloads/queue will not survive a restart. Nothing pretends to persist.
 */
export type DownloadKind = 'lesson' | 'vocabulary' | 'flashcards';
export interface DownloadItem {
  id: string; kind: DownloadKind; title: string;
  payload: Record<string, unknown>; downloadedAt: number;
}
export interface Completion {
  id: string; kind: string; payload: Record<string, unknown>; completedAt: number;
}

export interface LocalStore {
  persistent: boolean;
  loadQueue(): Promise<SyncOperation[]>;
  saveQueue(queue: SyncOperation[]): Promise<void>;
  listDownloads(): Promise<DownloadItem[]>;
  putDownload(item: DownloadItem): Promise<void>;
  removeDownload(id: string): Promise<void>;
  listCompletions(): Promise<Completion[]>;
  addCompletion(c: Completion): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string | null): Promise<void>;
}

function memoryStore(): LocalStore {
  let queue: SyncOperation[] = [];
  const downloads = new Map<string, DownloadItem>();
  const completions: Completion[] = [];
  const meta = new Map<string, string>();
  return {
    persistent: false,
    loadQueue: async () => queue,
    saveQueue: async (q) => { queue = q; },
    listDownloads: async () => [...downloads.values()].sort((a, b) => b.downloadedAt - a.downloadedAt),
    putDownload: async (item) => { downloads.set(item.id, item); },
    removeDownload: async (id) => { downloads.delete(id); },
    listCompletions: async () => [...completions].sort((a, b) => b.completedAt - a.completedAt),
    addCompletion: async (c) => { completions.push(c); },
    getMeta: async (key) => meta.get(key) ?? null,
    setMeta: async (key, value) => { if (value === null) meta.delete(key); else meta.set(key, value); },
  };
}

async function sqliteStore(): Promise<LocalStore> {
  const db = await SQLite.openDatabaseAsync('lingora-offline.db');
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS downloads (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL,
      payload TEXT NOT NULL, downloaded_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_queue (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS completions (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL,
      completed_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return {
    persistent: true,
    async loadQueue() {
      const rows = await db.getAllAsync<{ payload: string }>('SELECT payload FROM sync_queue');
      // Rows store one op each; reuse the validating parser per row.
      return rows.flatMap((r) => deserializeQueue(`[${r.payload}]`));
    },
    async saveQueue(queue) {
      await db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM sync_queue');
        for (const op of queue) {
          await db.runAsync('INSERT INTO sync_queue (id, payload) VALUES (?, ?)',
            op.id, JSON.stringify(op));
        }
      });
      void serializeQueue; // (kept for symmetry/testing of the wire format)
    },
    async listDownloads() {
      const rows = await db.getAllAsync<{
        id: string; kind: string; title: string; payload: string; downloaded_at: number;
      }>('SELECT * FROM downloads ORDER BY downloaded_at DESC');
      return rows.map((r) => ({
        id: r.id, kind: r.kind as DownloadKind, title: r.title,
        payload: JSON.parse(r.payload) as Record<string, unknown>,
        downloadedAt: r.downloaded_at,
      }));
    },
    async putDownload(item) {
      await db.runAsync(
        `INSERT INTO downloads (id, kind, title, payload, downloaded_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET kind=excluded.kind, title=excluded.title,
           payload=excluded.payload, downloaded_at=excluded.downloaded_at`,
        item.id, item.kind, item.title, JSON.stringify(item.payload), item.downloadedAt,
      );
    },
    async removeDownload(id) {
      await db.runAsync('DELETE FROM downloads WHERE id = ?', id);
    },
    async listCompletions() {
      const rows = await db.getAllAsync<{
        id: string; kind: string; payload: string; completed_at: number;
      }>('SELECT * FROM completions ORDER BY completed_at DESC LIMIT 200');
      return rows.map((r) => ({
        id: r.id, kind: r.kind,
        payload: JSON.parse(r.payload) as Record<string, unknown>,
        completedAt: r.completed_at,
      }));
    },
    async addCompletion(c) {
      await db.runAsync(
        `INSERT INTO completions (id, kind, payload, completed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET payload=excluded.payload, completed_at=excluded.completed_at`,
        c.id, c.kind, JSON.stringify(c.payload), c.completedAt,
      );
    },
    async getMeta(key) {
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM meta WHERE key = ?', key);
      return row?.value ?? null;
    },
    async setMeta(key, value) {
      if (value === null) await db.runAsync('DELETE FROM meta WHERE key = ?', key);
      else {
        await db.runAsync(
          `INSERT INTO meta (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, value);
      }
    },
  };
}

let storePromise: Promise<LocalStore> | null = null;
/** Singleton; web/unsupported resolves to the honest in-memory store. */
export function getLocalStore(): Promise<LocalStore> {
  if (!storePromise) {
    storePromise = Platform.OS === 'web'
      ? Promise.resolve(memoryStore())
      : sqliteStore().catch(() => memoryStore());
  }
  return storePromise;
}
