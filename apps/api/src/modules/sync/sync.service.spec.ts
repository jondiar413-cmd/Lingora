jest.mock('../../common/prisma/prisma.service', () => ({
  PrismaService: class PrismaService {},
}));
jest.mock('@lingora/shared', () => ({
  // Planned Phase 4 shared conflict logic (reference LWW behaviour).
  resolveConflict: (local: any, remote: any) => {
    let winner = 'remote';
    if (local.version != null && remote.version != null && local.version !== remote.version) {
      winner = local.version > remote.version ? 'local' : 'remote';
    } else if (new Date(local.updatedAt).getTime() !== new Date(remote.updatedAt).getTime()) {
      winner = new Date(local.updatedAt).getTime() > new Date(remote.updatedAt).getTime() ? 'local' : 'remote';
    }
    return { winner, record: winner === 'local' ? local : remote, reason: 'version' };
  },
}), { virtual: false });

import { SyncService } from './sync.service';

function makePrisma() {
  return {
    syncRecord: {
      findUnique: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn(async ({ create }: any) => ({ id: 'sr1', serverVersion: 1, ...create })),
    },
  };
}
const change = (over: Record<string, unknown> = {}) => ({
  entityType: 'flashcard', entityId: 'card-1', operation: 'upsert' as const,
  payload: { front: 'house' }, clientUpdatedAt: '2026-01-02T10:00:00.000Z',
  clientVersion: 2, ...over,
});

describe('SyncService.push', () => {
  it('accepts new entities and reports per-entity results', async () => {
    const prisma = makePrisma();
    const svc = new SyncService(prisma as never);
    const result = await svc.push('me', { changes: [change()] });
    expect(result.results).toEqual([{
      entityType: 'flashcard', entityId: 'card-1', status: 'accepted', serverVersion: 1,
    }]);
    expect(result.accepted).toEqual(['flashcard:card-1']);
    expect(result.conflicts).toEqual([]);
  });

  it('older client version conflicts and returns the server copy', async () => {
    const prisma = makePrisma();
    prisma.syncRecord.findUnique.mockResolvedValue({
      id: 'sr1', entityType: 'flashcard', entityId: 'card-1',
      clientVersion: 5, serverVersion: 3,
      clientUpdatedAt: new Date('2026-01-03T10:00:00.000Z'),
      payload: { front: 'newer' },
    });
    const svc = new SyncService(prisma as never);
    const result = await svc.push('me', { changes: [change()] });
    expect(result.results[0]).toMatchObject({ status: 'conflict', serverVersion: 3 });
    expect(result.conflicts[0].server).toMatchObject({ payload: { front: 'newer' } });
    expect(prisma.syncRecord.upsert).not.toHaveBeenCalled();
  });

  it('newer timestamp wins on version tie; deletes are tombstones', async () => {
    const prisma = makePrisma();
    prisma.syncRecord.findUnique.mockResolvedValue({
      id: 'sr1', clientVersion: 2, serverVersion: 1,
      clientUpdatedAt: new Date('2026-01-01T10:00:00.000Z'),
    });
    const svc = new SyncService(prisma as never);
    const result = await svc.push('me', {
      changes: [change({ operation: 'delete', payload: {} })],
    });
    expect(result.results[0].status).toBe('accepted');
    const upsertArg = prisma.syncRecord.upsert.mock.calls[0][0];
    expect(upsertArg.update.deletedAt).toBeInstanceOf(Date);
    expect(upsertArg.update.serverVersion).toEqual({ increment: 1 });
  });
});

describe('SyncService.pull/reconcile', () => {
  it('pull returns changes after the cursor with a new cursor', async () => {
    const prisma = makePrisma();
    prisma.syncRecord.findMany.mockResolvedValue([
      { entityId: 'a', updatedAt: new Date('2026-01-02T00:00:00.000Z') },
      { entityId: 'b', updatedAt: new Date('2026-01-03T00:00:00.000Z') },
    ]);
    const svc = new SyncService(prisma as never);
    const result = await svc.pull('me', '2026-01-01T00:00:00.000Z');
    expect(result.changes).toHaveLength(2);
    expect(result.cursor).toBe('2026-01-03T00:00:00.000Z');
  });

  it('reconcile pushes then pulls in one call', async () => {
    const prisma = makePrisma();
    prisma.syncRecord.findMany.mockResolvedValue([
      { entityId: 'x', updatedAt: new Date('2026-01-04T00:00:00.000Z') },
    ]);
    const svc = new SyncService(prisma as never);
    const result = await svc.reconcile('me', {
      changes: [change()], since: '2026-01-01T00:00:00.000Z',
    });
    expect(result.accepted).toEqual(['flashcard:card-1']);
    expect(result.changes).toHaveLength(1);
    expect(result.cursor).toBe('2026-01-04T00:00:00.000Z');
  });
});
