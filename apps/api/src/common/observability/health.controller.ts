import { Controller, Get, Headers, Optional, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { timingSafeEqual } from 'node:crypto';
import type { Response } from 'express';
import { getEnv } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { QueueService } from '../queue/queue.service';
import { MetricsService } from './metrics.service';
import { SentryService } from './sentry.service';

/**
 * Liveness / readiness / Prometheus scrape endpoints.
 * Paths (global prefix applies): GET /api/v1/health/live,
 * GET /api/v1/health/ready, GET /api/v1/metrics.
 *
 * Liveness never touches dependencies (a DB outage must not restart-loop
 * the process). Readiness checks the database for real (SELECT 1) and
 * reports Redis as ok / disabled (REDIS_URL unset — queue features degrade,
 * documented) / error. It never claims a dependency is up without probing.
 *
 * /metrics auth: when METRICS_TOKEN is set, scrapes must present it
 * (Authorization: Bearer … or x-metrics-token). In production with no token
 * configured the endpoint refuses (503) rather than exposing operational
 * data unauthenticated; in development it is open for local Prometheus.
 */
@ApiExcludeController()
@Controller()
export class HealthController {
  constructor(
    private readonly metrics: MetricsService,
    private readonly sentry: SentryService,
    @Optional() private readonly prisma?: PrismaService,
    @Optional() private readonly queue?: QueueService,
  ) {}

  @Get('health/live')
  live(@Res() res: Response): void {
    res.status(200).json({ status: 'ok', service: 'lingora-api', uptimeSeconds: Math.round(process.uptime()) });
  }

  @Get('health')
  health(@Res() res: Response): void {
    this.live(res);
  }

  @Get('health/ready')
  async ready(@Res() res: Response): Promise<void> {
    const checks: Record<string, string> = {};
    let ready = true;

    if (this.prisma) {
      try {
        await Promise.race([
          this.prisma.$queryRaw`SELECT 1`,
          new Promise((_, reject) => { const t = setTimeout(() => reject(new Error('timeout')), 2000); t.unref?.(); }),
        ]);
        checks.database = 'ok';
      } catch {
        checks.database = 'error';
        ready = false;
      }
    } else {
      checks.database = 'unavailable';
      ready = false;
    }

    if (!getEnv().REDIS_URL) {
      checks.redis = 'disabled'; // queue enqueue() drops jobs; see QueueService
    } else if (this.queue) {
      const ping = await this.queue.ping().catch(() => false);
      checks.redis = ping ? 'ok' : 'error';
      if (!ping) ready = false;
    } else {
      checks.redis = 'unavailable';
      ready = false;
    }

    checks.sentry = this.sentry.enabled ? 'configured' : 'disabled';
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', checks });
  }

  @Get('metrics')
  metricsEndpoint(
    @Res() res: Response,
    @Headers('authorization') authorization?: string,
    @Headers('x-metrics-token') headerToken?: string,
  ): void {
    const env = getEnv();
    const expected = env.METRICS_TOKEN.trim();
    if (!expected && env.NODE_ENV === 'production') {
      res.status(503).json({
        error: { code: 'METRICS_NOT_CONFIGURED', message: 'Set METRICS_TOKEN to enable Prometheus scrapes in production.' },
      });
      return;
    }
    if (expected) {
      const presented = headerToken ?? authorization?.replace(/^Bearer\s+/i, '') ?? '';
      const a = Buffer.from(presented);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Invalid metrics token.' } });
        return;
      }
    }
    res
      .status(200)
      .setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
      .send(this.metrics.renderPrometheus());
  }
}
