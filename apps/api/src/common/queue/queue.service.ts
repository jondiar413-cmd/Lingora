import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { getEnv } from '../config/env';
import { MetricsService } from '../observability/metrics.service';

export interface EnqueueOptions {
  /** Delay before the job becomes runnable (e.g. account-purge grace period). */
  delayMs?: number;
  /** Idempotency key: BullMQ deduplicates jobs with the same id per queue. */
  jobId?: string;
}

/**
 * BullMQ producer (notifications, media processing, AI summaries, SRS nudges,
 * privacy purge). Lazily connects only when REDIS_URL is set; without it,
 * enqueue() returns false (callers must surface that honestly) and the drop
 * is counted in metrics. Workers are a separate process/entrypoint — TODO:
 * add src/worker.ts consuming these queues and calling
 * MetricsService.recordQueueCompleted() per finished job.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private connection?: IORedis;
  private queues = new Map<string, Queue>();

  constructor(@Optional() private readonly metrics?: MetricsService) {}

  async enqueue(
    queueName: string,
    jobName: string,
    data: Record<string, unknown>,
    options: EnqueueOptions = {},
  ): Promise<boolean> {
    const url = getEnv().REDIS_URL;
    if (!url) {
      this.logger.warn(`REDIS_URL unset; dropping job ${queueName}/${jobName}`);
      this.metrics?.recordQueueDropped(queueName);
      return false;
    }
    this.connection ??= new IORedis(url, { maxRetriesPerRequest: null });
    let queue = this.queues.get(queueName);
    if (!queue) { queue = new Queue(queueName, { connection: this.connection }); this.queues.set(queueName, queue); }
    await queue.add(jobName, data, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      ...(options.delayMs ? { delay: options.delayMs } : {}),
      ...(options.jobId ? { jobId: options.jobId } : {}),
    });
    this.metrics?.recordQueueEnqueued(queueName);
    return true;
  }

  /** Real Redis probe for readiness; false when REDIS_URL is unset. */
  async ping(): Promise<boolean> {
    const url = getEnv().REDIS_URL;
    if (!url) return false;
    this.connection ??= new IORedis(url, { maxRetriesPerRequest: null, connectTimeout: 2000 });
    const reply = await Promise.race([
      this.connection.ping(),
      new Promise<never>((_, reject) => { const t = setTimeout(() => reject(new Error('redis ping timeout')), 2000); t.unref?.(); }),
    ]);
    return reply === 'PONG';
  }

  async onModuleDestroy(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    this.connection?.disconnect();
  }
}
