import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import { getEnv } from './common/config/env';
import { PrismaService } from './common/prisma/prisma.service';
import { PrivacyService } from './modules/privacy/privacy.service';

/**
 * LINGORA BullMQ worker entrypoint (separate process from the HTTP API).
 *
 *   node dist/worker.js        (pnpm --filter @lingora/api start:worker)
 *
 * Queues consumed — these MUST stay in sync with the producers:
 *   - "notifications" / job "push"            { notificationId, userId }
 *       Producer: modules/notifications/notifications.service.ts notify()
 *   - "privacy"       / job "purge-account"   { userId }  (delayed by the
 *       account-deletion grace period, jobId "purge:<userId>")
 *       Producer: modules/privacy/privacy.service.ts deleteAccount()
 *   - "privacy"       / job "purge-due-accounts"  {}  (repeatable sweep,
 *       scheduled below; also enqueueable by an operator)
 *
 * Honesty rules:
 *   - Push delivery has NO FCM/APNs provider configured anywhere in this
 *     codebase yet (no credentials exist in the env contract), so the push
 *     handler does NOT pretend to deliver: it verifies the in-app
 *     notification row, counts devices that hold a push token, logs that
 *     delivery is not configured, and completes the job with
 *     { delivered: false, reason: 'push_provider_not_configured' }.
 *     Retrying would not configure a provider, so it does not throw.
 *     Wire a real sender here (and only then report delivered: true).
 *   - Privacy purge calls the real PrivacyService.purgeAccount() /
 *     purgeDueAccounts() logic directly (no Nest HTTP app needed:
 *     PrivacyService is a plain class over PrismaService).
 *   - Unknown job names throw, so they land in BullMQ's failed set instead
 *     of being silently swallowed.
 *
 * Requires the same env contract as the API (getEnv(): DATABASE_URL, JWT
 * secrets, ...) plus REDIS_URL — a worker without Redis has nothing to
 * consume, so it exits non-zero instead of idling and looking healthy.
 */

const logger = new Logger('Worker');

interface PushJobData {
  notificationId?: unknown;
  userId?: unknown;
}

interface PurgeJobData {
  userId?: unknown;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Invalid job payload: "${field}" must be a non-empty string`);
  }
  return value;
}

async function handlePushJob(
  prisma: PrismaService,
  job: Job<PushJobData>,
): Promise<Record<string, unknown>> {
  const notificationId = requireString(job.data?.notificationId, 'notificationId');
  const userId = requireString(job.data?.userId, 'userId');

  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true, type: true },
  });
  if (!notification) {
    // Row deleted (e.g. account purged) between enqueue and delivery.
    // Nothing to deliver and retrying cannot resurrect it.
    logger.warn(
      `notifications/push job ${job.id}: notification ${notificationId} not found; nothing to deliver`,
    );
    return { delivered: false, reason: 'notification_not_found' };
  }

  const devicesWithToken = await prisma.device.count({
    where: { userId, pushToken: { not: null } },
  });

  // TODO(push): send via FCM/APNs once provider credentials exist in the
  // env contract. Never log push tokens or notification title/body (PII).
  logger.warn(
    `notifications/push job ${job.id}: push provider NOT configured ` +
      `(no FCM/APNs sender wired); in-app notification ${notificationId} ` +
      `(type=${notification.type}) remains available in-app; ` +
      `devicesWithPushToken=${devicesWithToken}; NOT delivered to any device`,
  );
  return {
    delivered: false,
    reason: 'push_provider_not_configured',
    devicesWithPushToken: devicesWithToken,
  };
}

async function handlePrivacyJob(
  prisma: PrismaService,
  privacy: PrivacyService,
  job: Job<PurgeJobData>,
): Promise<Record<string, unknown>> {
  if (job.name === 'purge-due-accounts') {
    const { purgedUserIds } = await privacy.purgeDueAccounts();
    logger.log(
      `privacy/purge-due-accounts job ${job.id}: purged ${purgedUserIds.length} account(s)`,
    );
    return { purged: purgedUserIds.length };
  }

  if (job.name !== 'purge-account') {
    throw new Error(`Unknown privacy job name: ${job.name}`);
  }

  const userId = requireString(job.data?.userId, 'userId');
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, status: true, deletedAt: true },
  });
  if (!user) {
    logger.warn(`privacy/purge-account job ${job.id}: user ${userId} not found; nothing to purge`);
    return { purged: false, reason: 'user_not_found' };
  }

  // Defence in depth: the job is enqueued with a grace-period delay, but
  // never purge an account that is not deleted or whose grace period has
  // not actually elapsed (clock skew, manual requeue, misconfiguration).
  const graceDays = getEnv().ACCOUNT_DELETION_GRACE_DAYS;
  const cutoff = new Date(Date.now() - graceDays * 24 * 60 * 60 * 1000);
  if (user.status !== 'deleted' || !user.deletedAt || user.deletedAt > cutoff) {
    logger.warn(
      `privacy/purge-account job ${job.id}: user ${userId} is not past the ` +
        `${graceDays}-day deletion grace period (status=${user.status}); skipping purge`,
    );
    return { purged: false, reason: 'grace_period_not_elapsed' };
  }

  await privacy.purgeAccount(userId);
  logger.log(`privacy/purge-account job ${job.id}: purged account ${userId}`);
  return { purged: true };
}

export interface WorkerHandle {
  queues: string[];
  close: () => Promise<void>;
}

/**
 * Start BullMQ workers. Used by the standalone worker process AND by the
 * API process in single-service free hosting (RUN_WORKER_IN_PROCESS=true).
 * Throws when REDIS_URL is missing — callers decide whether that is fatal
 * (standalone worker: yes; API: guarded before calling, never fatal).
 * Does NOT install signal handlers or exit the process; close() is the
 * caller's responsibility.
 */
export async function startWorkers(): Promise<WorkerHandle> {
  const env = getEnv(); // fails fast on missing/invalid required env
  if (!env.REDIS_URL) {
    throw new Error('REDIS_URL is not set; the worker has no queues to consume.');
  }

  const prisma = new PrismaService();
  await prisma.$connect();
  const privacy = new PrivacyService(prisma);

  // One connection per Worker: BullMQ workers issue blocking commands, so
  // sharing a single ioredis instance between them is not safe.
  const connections: IORedis[] = [];
  const makeConnection = (): IORedis => {
    const connection = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });
    connection.on('error', (err: Error) => logger.error(`Redis connection error: ${err.message}`));
    connections.push(connection);
    return connection;
  };

  const notificationsWorker = new Worker<PushJobData>(
    'notifications',
    async (job) => {
      if (job.name !== 'push') throw new Error(`Unknown notifications job name: ${job.name}`);
      return handlePushJob(prisma, job);
    },
    { connection: makeConnection(), concurrency: 5 },
  );

  const privacyWorker = new Worker<PurgeJobData>(
    'privacy',
    async (job) => handlePrivacyJob(prisma, privacy, job),
    // Purges are destructive and transactional; keep them serial.
    { connection: makeConnection(), concurrency: 1 },
  );

  const workers = [notificationsWorker, privacyWorker];
  for (const worker of workers) {
    worker.on('completed', (job) =>
      logger.log(`${worker.name}/${job.name} job ${job.id} completed`),
    );
    worker.on('failed', (job, err) =>
      logger.error(
        `${worker.name}/${job?.name ?? '?'} job ${job?.id ?? '?'} failed ` +
          `(attempt ${job?.attemptsMade ?? '?'}): ${err.message}`,
      ),
    );
    worker.on('error', (err) => logger.error(`${worker.name} worker error: ${err.message}`));
  }

  // Safety-net sweep: if a delayed purge-account job was ever dropped
  // (Redis flush, enqueue while Redis was down), this daily repeatable job
  // still purges accounts past their grace period. Repeatable jobs are
  // deduplicated by BullMQ, so multiple worker replicas are safe.
  // Disable with WORKER_DISABLE_PRIVACY_SWEEP=true.
  let privacyQueue: Queue | undefined;
  if (process.env.WORKER_DISABLE_PRIVACY_SWEEP === 'true') {
    logger.warn('Privacy purge sweep disabled via WORKER_DISABLE_PRIVACY_SWEEP=true');
  } else {
    privacyQueue = new Queue('privacy', { connection: makeConnection() });
    await privacyQueue.add(
      'purge-due-accounts',
      {},
      {
        repeat: { pattern: '17 3 * * *' }, // daily 03:17 UTC
        jobId: 'purge-due-accounts-sweep',
      },
    );
    logger.log('Scheduled daily privacy purge sweep (03:17 UTC, repeatable job)');
  }

  logger.log('Worker ready: consuming "notifications" and "privacy" queues');

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    logger.log('Closing workers (waiting for active jobs)...');
    await Promise.all(workers.map((worker) => worker.close()));
    await privacyQueue?.close();
    await prisma.$disconnect();
    await Promise.all(connections.map((connection) => connection.quit().catch(() => undefined)));
    logger.log('Workers shut down cleanly');
  };

  return { queues: ['notifications', 'privacy'], close };
}

async function main(): Promise<void> {
  let handle: WorkerHandle;
  try {
    handle = await startWorkers();
  } catch (err) {
    logger.error(`Worker failed to start: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.log(`Received ${signal}; shutting down...`);
    const forceExit = setTimeout(() => {
      logger.error('Graceful shutdown timed out after 30s; forcing exit');
      process.exit(1);
    }, 30_000);
    forceExit.unref();
    handle.close()
      .then(() => process.exit(0))
      .catch((err: unknown) => {
        logger.error(`Error during shutdown: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
      });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// Standalone entrypoint only (node dist/worker.js). Importing this module
// from the API (in-process mode) must not auto-start anything.
if (require.main === module) {
  void main();
}
