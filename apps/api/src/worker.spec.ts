/**
 * In-process worker wiring (free single-service hosting): startWorkers must
 * create both queue workers, schedule the privacy sweep, and close cleanly —
 * without installing signal handlers or exiting (the API owns the process).
 * BullMQ/ioredis/Prisma are mocked; no Redis or DB is touched.
 */

const workerInstances: Array<{ name: string; close: jest.Mock; on: jest.Mock }> = [];
const queueInstances: Array<{ name: string; add: jest.Mock; close: jest.Mock }> = [];

jest.mock('bullmq', () => ({
  Worker: jest.fn().mockImplementation((name: string) => {
    const instance = { name, close: jest.fn().mockResolvedValue(undefined), on: jest.fn() };
    workerInstances.push(instance);
    return instance;
  }),
  Queue: jest.fn().mockImplementation((name: string) => {
    const instance = {
      name,
      add: jest.fn().mockResolvedValue({ id: 'sweep' }),
      close: jest.fn().mockResolvedValue(undefined),
    };
    queueInstances.push(instance);
    return instance;
  }),
}));

jest.mock('ioredis', () =>
  jest.fn().mockImplementation(() => ({
    on: jest.fn(),
    quit: jest.fn().mockResolvedValue('OK'),
  })),
);

jest.mock('./common/prisma/prisma.service', () => ({
  PrismaService: jest.fn().mockImplementation(() => ({
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('./modules/privacy/privacy.service', () => ({
  PrivacyService: jest.fn().mockImplementation(() => ({})),
}));

import { resetEnvCacheForTests } from './common/config/env';
import { startWorkers } from './worker';

function setEnv(redisUrl: string): void {
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/lingora';
  process.env.JWT_ACCESS_SECRET = 'a'.repeat(32);
  process.env.JWT_REFRESH_SECRET = 'b'.repeat(32);
  if (redisUrl) process.env.REDIS_URL = redisUrl;
  else delete process.env.REDIS_URL;
  delete process.env.WORKER_DISABLE_PRIVACY_SWEEP;
  resetEnvCacheForTests();
}

describe('startWorkers (in-process mode)', () => {
  beforeEach(() => {
    workerInstances.length = 0;
    queueInstances.length = 0;
  });
  afterEach(() => resetEnvCacheForTests());

  it('starts notifications + privacy workers and the daily sweep', async () => {
    setEnv('rediss://example.upstash.io:6379');
    const handle = await startWorkers();
    expect(handle.queues).toEqual(['notifications', 'privacy']);
    expect(workerInstances.map((w) => w.name)).toEqual(['notifications', 'privacy']);
    expect(queueInstances).toHaveLength(1);
    expect(queueInstances[0].add).toHaveBeenCalledWith(
      'purge-due-accounts',
      {},
      expect.objectContaining({ repeat: { pattern: '17 3 * * *' } }),
    );
    await handle.close();
    for (const w of workerInstances) expect(w.close).toHaveBeenCalledTimes(1);
    expect(queueInstances[0].close).toHaveBeenCalledTimes(1);
    // Idempotent close: second call is a no-op.
    await handle.close();
    for (const w of workerInstances) expect(w.close).toHaveBeenCalledTimes(1);
  });

  it('throws (does not exit) when REDIS_URL is missing', async () => {
    setEnv('');
    await expect(startWorkers()).rejects.toThrow('REDIS_URL is not set');
    expect(workerInstances).toHaveLength(0);
  });
});
