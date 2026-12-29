/**
 * Observability unit tests: PII scrubbing, Prometheus rendering, Sentry
 * adapter honesty (disabled when unset), correlation ids, health/metrics
 * endpoint auth, CORS allowlist validation, OTel bootstrap honesty.
 * No network, no DB: Prisma/Queue are mocks.
 */
jest.mock('../prisma/prisma.service', () => ({ PrismaService: class PrismaService {} }));
jest.mock('../queue/queue.service', () => ({ QueueService: class QueueService {} }));

import { corsAllowlist, resetEnvCacheForTests, type Env } from '../config/env';
import { resolveCorrelationId, runWithCorrelationId, getCorrelationId } from './correlation';
import { HealthController } from './health.controller';
import { MetricsService, normalizeRoute } from './metrics.service';
import { scrubString, scrubValue } from './pii-scrub';
import { parseSentryDsn, SentryService } from './sentry.service';
import { initTracing } from './tracing';

const savedEnv = { ...process.env };

function setBaseEnv(): void {
  process.env.DATABASE_URL = 'postgresql://u:p@localhost:5432/lingora';
  process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789-abcdef';
  process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-0123456789-abcdef';
  delete process.env.SENTRY_DSN;
  delete process.env.METRICS_TOKEN;
  process.env.NODE_ENV = 'test';
  resetEnvCacheForTests();
}

beforeEach(setBaseEnv);
afterAll(() => { process.env = savedEnv; resetEnvCacheForTests(); });

describe('pii scrubbing', () => {
  it('scrubs emails, bearer tokens, JWTs, API keys, URL credentials, phones', () => {
    const input =
      'user a.b@example.com Bearer abc.def.ghi key sk-proj-1234567890abcdef ' +
      'db postgres://user:pass@host/db phone +989123456789 ' +
      'jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart';
    const out = scrubString(input);
    expect(out).not.toContain('example.com');
    expect(out).not.toContain('sk-proj');
    expect(out).not.toContain('user:pass');
    expect(out).not.toContain('989123456789');
    expect(out).not.toContain('eyJhbGci');
    expect(out).toContain('[REDACTED]');
  });

  it('redacts sensitive keys, handles circular/deep structures', () => {
    const circular: Record<string, unknown> = { name: 'x', password: 'hunter2', nested: { refreshToken: 'abc', ok: 1 } };
    circular.self = circular;
    const out = scrubValue(circular) as Record<string, unknown>;
    expect(out.password).toBe('[REDACTED]');
    expect((out.nested as Record<string, unknown>).refreshToken).toBe('[REDACTED]');
    expect((out.nested as Record<string, unknown>).ok).toBe(1);
    expect(out.self).toBe('[Circular]');
    expect(out.name).toBe('x');
  });

  it('does not mangle ordinary learning content / ids', () => {
    expect(scrubString('Lesson 3: present perfect, score 85')).toBe('Lesson 3: present perfect, score 85');
  });
});

describe('metrics', () => {
  it('renders counters, histogram, ai usage and queue depth in Prometheus format', () => {
    const m = new MetricsService();
    m.recordHttpRequest('GET', '/api/v1/users/me', 200, 0.042);
    m.recordHttpRequest('GET', '/api/v1/users/me', 200, 0.2);
    m.recordHttpRequest('POST', '/api/v1/ai/chat', 503, 1.5);
    m.recordAiUsage('chat', 120, 45);
    m.recordAiUsage('stt');
    m.recordQueueEnqueued('notifications');
    m.recordQueueEnqueued('notifications');
    m.recordQueueCompleted('notifications');
    m.recordQueueDropped('privacy');
    const text = m.renderPrometheus();
    expect(text).toContain('lingora_http_requests_total{method="GET",route="/users/me",status="200"} 2');
    expect(text).toContain('lingora_http_requests_total{method="POST",route="/ai/chat",status="503"} 1');
    expect(text).toContain('lingora_http_request_duration_seconds_bucket{method="GET",route="/users/me",le="0.05"} 1');
    expect(text).toContain('lingora_http_request_duration_seconds_count{method="GET",route="/users/me"} 2');
    expect(text).toContain('lingora_ai_requests_total{feature="chat"} 1');
    expect(text).toContain('lingora_ai_tokens_total{direction="input",feature="chat"} 120');
    expect(text).toContain('lingora_queue_depth{queue="notifications"} 1');
    expect(text).toContain('lingora_queue_jobs_dropped_total{queue="privacy"} 1');
    expect(text).toContain('# TYPE lingora_http_requests_total counter');
  });

  it('normalises id segments to bound label cardinality', () => {
    expect(normalizeRoute('/api/v1/lesson/clx1234567890abcdefghij')).toBe('/lesson/:id');
    expect(normalizeRoute('/api/v1/users/me?x=1')).toBe('/users/me');
  });
});

describe('sentry adapter', () => {
  it('is honestly disabled when DSN is unset (sends nothing)', async () => {
    const sentry = new SentryService();
    sentry.fetchImpl = jest.fn() as never;
    expect(sentry.enabled).toBe(false);
    expect(sentry.status()).toMatchObject({ enabled: false, reason: 'dsn_unset' });
    await expect(sentry.captureException(new Error('boom'))).resolves.toBe(false);
    expect(sentry.fetchImpl).not.toHaveBeenCalled();
  });

  it('is disabled with invalid_dsn for malformed DSN', () => {
    process.env.SENTRY_DSN = 'not-a-dsn';
    const sentry = new SentryService();
    expect(sentry.enabled).toBe(false);
    expect(sentry.status().reason).toBe('invalid_dsn');
    expect(parseSentryDsn('https://publickey@o0.ingest.sentry.io/12345')?.ingestUrl)
      .toBe('https://o0.ingest.sentry.io/api/12345/envelope/');
  });

  it('sends a scrubbed envelope when DSN is set', async () => {
    process.env.SENTRY_DSN = 'https://publickey@o0.ingest.sentry.io/12345';
    const sentry = new SentryService();
    const fetchMock = jest.fn(async () => ({ ok: true, status: 200 }));
    sentry.fetchImpl = fetchMock as never;
    const ok = await runWithCorrelationId('corr-12345678', () =>
      sentry.captureException(new Error('failed for user@example.com'), {
        password: 'hunter2', route: '/ai/chat',
      }),
    );
    expect(ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { body: string }];
    expect(url).toBe('https://o0.ingest.sentry.io/api/12345/envelope/');
    expect(init.body).not.toContain('user@example.com');
    expect(init.body).not.toContain('hunter2');
    expect(init.body).toContain('corr-12345678');
  });

  it('returns false (never throws) when ingest fails', async () => {
    process.env.SENTRY_DSN = 'https://publickey@o0.ingest.sentry.io/12345';
    const sentry = new SentryService();
    sentry.fetchImpl = jest.fn(async () => { throw new Error('network down'); }) as never;
    await expect(sentry.captureMessage('hello')).resolves.toBe(false);
  });
});

describe('correlation ids', () => {
  it('keeps sane inbound ids, replaces junk, propagates via ALS', () => {
    expect(resolveCorrelationId('abc-12345678')).toBe('abc-12345678');
    expect(resolveCorrelationId('bad id with spaces!!')).not.toBe('bad id with spaces!!');
    expect(resolveCorrelationId(undefined)).toMatch(/^[0-9a-f-]{36}$/);
    runWithCorrelationId('corr-abcdefgh', () => {
      expect(getCorrelationId()).toBe('corr-abcdefgh');
    });
    expect(getCorrelationId()).toBeUndefined();
  });
});

describe('health + metrics endpoints', () => {
  function mockRes() {
    const res = {
      statusCode: 0, body: undefined as unknown, headers: {} as Record<string, string>,
      status(code: number) { this.statusCode = code; return this; },
      json(body: unknown) { this.body = body; return this; },
      setHeader(k: string, v: string) { this.headers[k] = v; return this; },
      send(body: unknown) { this.body = body; return this; },
    };
    return res;
  }

  it('liveness is dependency-free; readiness probes DB and reports redis disabled', async () => {
    const prisma = { $queryRaw: jest.fn(async () => [{ '?column?': 1 }]) };
    const controller = new HealthController(new MetricsService(), new SentryService(), prisma as never, undefined);
    const live = mockRes();
    controller.live(live as never);
    expect(live.statusCode).toBe(200);
    const ready = mockRes();
    delete process.env.REDIS_URL;
    resetEnvCacheForTests();
    await controller.ready(ready as never);
    expect(ready.statusCode).toBe(200);
    expect(ready.body).toMatchObject({ status: 'ready', checks: { database: 'ok', redis: 'disabled', sentry: 'disabled' } });
  });

  it('readiness is 503 when the database probe fails', async () => {
    const prisma = { $queryRaw: jest.fn(async () => { throw new Error('down'); }) };
    const controller = new HealthController(new MetricsService(), new SentryService(), prisma as never, undefined);
    const res = mockRes();
    await controller.ready(res as never);
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ status: 'not_ready', checks: { database: 'error' } });
  });

  it('metrics requires the token when configured; refuses in prod without one', () => {
    const controller = new HealthController(new MetricsService(), new SentryService(), undefined, undefined);
    process.env.METRICS_TOKEN = 'scrape-secret';
    resetEnvCacheForTests();
    const denied = mockRes();
    controller.metricsEndpoint(denied as never, 'Bearer wrong', undefined);
    expect(denied.statusCode).toBe(401);
    const allowed = mockRes();
    controller.metricsEndpoint(allowed as never, 'Bearer scrape-secret', undefined);
    expect(allowed.statusCode).toBe(200);
    expect(String(allowed.body)).toContain('lingora_process_uptime_seconds');

    delete process.env.METRICS_TOKEN;
    process.env.NODE_ENV = 'production';
    resetEnvCacheForTests();
    const prod = mockRes();
    controller.metricsEndpoint(prod as never, undefined, undefined);
    expect(prod.statusCode).toBe(503);
  });
});

describe('cors allowlist + tracing bootstrap', () => {
  it('drops wildcards and malformed origins, keeps exact origins', () => {
    const env = { CORS_ORIGINS: 'https://cms.example.com, *, not a url, http://localhost:8081/path, http://localhost:8081' } as Env;
    expect(corsAllowlist(env)).toEqual(['https://cms.example.com', 'http://localhost:8081']);
  });

  it('tracing is honestly disabled without endpoint or SDK', () => {
    expect(initTracing({})).toMatchObject({ enabled: false, reason: 'endpoint_unset' });
    expect(initTracing({ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318' }))
      .toMatchObject({ enabled: false, reason: 'sdk_not_installed', endpointConfigured: true });
  });
});
