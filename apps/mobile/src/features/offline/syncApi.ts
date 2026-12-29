import { api, unwrapList } from '../../lib/api';
import { asRecord, str, tryApi, unwrapData, type ApiResult } from '../../lib/apiResult';
import type { SyncOperation } from './queue';
import type { DownloadItem, DownloadKind } from './localStore';

/**
 * Sync endpoints (REST /api/v1):
 *   POST /sync/push { operations: [{id,type,payload,createdAt}] }
 *        -> { acceptedIds?: string[], rejectedIds?: string[] }
 *        When the server omits acceptedIds, a 2xx means the whole batch
 *        was accepted (documented contract assumption).
 *   GET  /sync/pull?since=<cursor> -> { changes, cursor, serverTime }
 *   GET  /offline/catalog -> downloadable lesson/vocabulary/flashcard sets
 */
export interface PushOutcome { acceptedIds: string[]; rejectedIds: string[] }
export interface PullOutcome { changeCount: number; cursor: string | null }

export function normalizePush(payload: unknown, sentIds: string[]): PushOutcome {
  const data = unwrapData(payload) ?? {};
  const ids = (v: unknown): string[] | null =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
  const accepted = ids(data.acceptedIds) ?? ids(data.accepted) ?? ids(data.appliedIds);
  const rejected = ids(data.rejectedIds) ?? ids(data.rejected) ?? [];
  return {
    acceptedIds: accepted ?? sentIds.filter((id) => !rejected.includes(id)),
    rejectedIds: rejected,
  };
}

export async function pushOperations(ops: SyncOperation[]): Promise<ApiResult<PushOutcome>> {
  return tryApi(async () => {
    const payload = await api.post<unknown>('/sync/push', {
      operations: ops.map((o) => ({
        id: o.id, type: o.type, payload: o.payload,
        createdAt: new Date(o.createdAt).toISOString(),
      })),
    });
    return normalizePush(payload, ops.map((o) => o.id));
  });
}

export async function pullChanges(since: string | null): Promise<ApiResult<PullOutcome>> {
  return tryApi(async () => {
    const path = since ? `/sync/pull?since=${encodeURIComponent(since)}` : '/sync/pull';
    const payload = await api.get<unknown>(path);
    const data = unwrapData(payload) ?? {};
    const changes = Array.isArray(data.changes) ? data.changes : unwrapList<unknown>(payload);
    return {
      changeCount: changes.length,
      cursor: str(data.cursor, data.nextCursor, data.serverTime) ?? since,
    };
  });
}

export interface CatalogItem {
  id: string; kind: DownloadKind; title: string; description?: string;
  payload: Record<string, unknown>;
}

export function normalizeCatalog(payload: unknown): CatalogItem[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.catalog) ? root.catalog
    : root && Array.isArray(root.items) ? root.items
    : unwrapList<unknown>(payload);
  const out: CatalogItem[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id) : undefined;
    const title = r ? str(r.title, r.name) : undefined;
    const kind = r?.kind;
    if (!r || !id || !title) continue;
    if (kind !== 'lesson' && kind !== 'vocabulary' && kind !== 'flashcards') continue;
    out.push({
      id, kind, title, description: str(r.description),
      payload: asRecord(r.payload) ?? asRecord(r.content) ?? r,
    });
  }
  return out;
}

export async function fetchCatalog(): Promise<ApiResult<CatalogItem[]>> {
  return tryApi(async () => normalizeCatalog(await api.get<unknown>('/offline/catalog')));
}

export function catalogToDownload(item: CatalogItem, now = Date.now()): DownloadItem {
  return { id: item.id, kind: item.kind, title: item.title, payload: item.payload, downloadedAt: now };
}
