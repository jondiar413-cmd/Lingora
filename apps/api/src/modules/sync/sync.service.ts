import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../common/prisma/prisma.service';
import { resolveConflict } from '../../common/shared-phase4';

/**
 * Offline-first sync contract.
 *  POST /sync/push       { changes: [...] } -> per-entity results
 *  GET  /sync/pull?since=<ISO cursor>       -> { changes, cursor }
 *  POST /sync/reconcile  push + pull in one round trip
 *
 * Conflict policy (shared resolveConflict): last-write-wins per
 * (user, entityType, entityId) — higher clientVersion wins, ties break on
 * clientUpdatedAt, exact ties keep the server copy so retries are
 * idempotent. Deletes are tombstones, never hard deletes.
 * TODO: per-entity appliers projecting payloads into domain tables.
 */
export const syncChangeSchema = z.object({
  entityType: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/).max(64),
  entityId: z.string().min(1).max(128),
  operation: z.enum(['upsert', 'delete']).default('upsert'),
  payload: z.record(z.unknown()).default({}),
  clientUpdatedAt: z.string().datetime(),
  clientVersion: z.number().int().min(0).default(0),
  deviceId: z.string().min(1).max(128).optional(),
});
export const syncPushSchema = z.object({
  changes: z.array(syncChangeSchema).min(1).max(500),
});
export type SyncPushDto = z.infer<typeof syncPushSchema>;

export const syncReconcileSchema = syncPushSchema.extend({
  since: z.string().datetime().optional(),
});
export type SyncReconcileDto = z.infer<typeof syncReconcileSchema>;

export interface SyncEntityResult {
  entityType: string;
  entityId: string;
  status: 'accepted' | 'conflict';
  serverVersion: number;
  server?: unknown;
}

@Injectable()
export class SyncService {
  constructor(private readonly prisma: PrismaService) {}

  async push(userId: string, dto: SyncPushDto) {
    const results: SyncEntityResult[] = [];
    for (const change of dto.changes) {
      const clientUpdatedAt = new Date(change.clientUpdatedAt);
      const where = {
        userId_entityType_entityId: {
          userId, entityType: change.entityType, entityId: change.entityId,
        },
      };
      const existing = await this.prisma.syncRecord.findUnique({ where });
      if (existing) {
        const winner = resolveConflict(
          { clientVersion: change.clientVersion, clientUpdatedAt },
          {
            clientVersion: existing.clientVersion,
            serverVersion: existing.serverVersion,
            clientUpdatedAt: existing.clientUpdatedAt,
          },
        );
        if (winner === 'remote') {
          results.push({
            entityType: change.entityType, entityId: change.entityId,
            status: 'conflict', serverVersion: existing.serverVersion, server: existing,
          });
          continue;
        }
      }
      const saved = await this.prisma.syncRecord.upsert({
        where,
        update: {
          operation: change.operation,
          payload: change.payload as unknown as object,
          clientUpdatedAt, clientVersion: change.clientVersion,
          deviceId: change.deviceId ?? null,
          serverVersion: { increment: 1 },
          deletedAt: change.operation === 'delete' ? new Date() : null,
        },
        create: {
          userId, entityType: change.entityType, entityId: change.entityId,
          operation: change.operation,
          payload: change.payload as unknown as object,
          clientUpdatedAt, clientVersion: change.clientVersion,
          deviceId: change.deviceId ?? null,
          deletedAt: change.operation === 'delete' ? new Date() : null,
        },
      });
      results.push({
        entityType: change.entityType, entityId: change.entityId,
        status: 'accepted', serverVersion: saved.serverVersion,
      });
    }
    return {
      results,
      // Back-compat with the Phase 1-3 response shape.
      accepted: results.filter((r) => r.status === 'accepted')
        .map((r) => `${r.entityType}:${r.entityId}`),
      conflicts: results.filter((r) => r.status === 'conflict')
        .map((r) => ({ entityType: r.entityType, entityId: r.entityId, server: r.server })),
    };
  }

  async pull(userId: string, since?: string, entityType?: string) {
    const sinceDate = since ? new Date(since) : new Date(0);
    const changes = await this.prisma.syncRecord.findMany({
      where: {
        userId, updatedAt: { gt: sinceDate },
        ...(entityType ? { entityType } : {}),
      },
      orderBy: { updatedAt: 'asc' }, take: 1000,
    }) as Array<{ updatedAt: Date }>;
    const cursor = changes.length
      ? changes[changes.length - 1].updatedAt.toISOString()
      : sinceDate.toISOString();
    return { changes, cursor };
  }

  async reconcile(userId: string, dto: SyncReconcileDto) {
    const pushed = await this.push(userId, dto);
    const pulled = await this.pull(userId, dto.since);
    return { ...pushed, changes: pulled.changes, cursor: pulled.cursor };
  }
}
