import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { corsAllowlist, getEnv, shouldRunWorkerInProcess } from './common/config/env';
import { ResponseEnvelopeInterceptor } from './common/errors/api-error';
import { PinoLogger } from './common/logging/pino-logger';
import { initTracing } from './common/observability/tracing';

async function bootstrap(): Promise<void> {
  const env = getEnv(); // fails fast on missing/invalid required env
  // Honest no-op unless OTEL_EXPORTER_OTLP_ENDPOINT is set AND the OTel SDK
  // is installed (see common/observability/tracing.ts).
  initTracing();
  // rawBody: Stripe webhook signature verification needs the exact bytes.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new PinoLogger(),
    rawBody: true,
    // Parsers are registered explicitly below with BODY_LIMIT_BYTES;
    // leaving the defaults on would shadow those limits.
    bodyParser: false,
  });

  app.setGlobalPrefix('api/v1');
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', 1);
  // Security headers. CSP is deny-by-default for this JSON API (Swagger UI
  // needs inline assets, so it is only relaxed outside production).
  app.use(helmet({
    contentSecurityPolicy: env.NODE_ENV === 'production'
      ? { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }
      : false,
    crossOriginResourcePolicy: { policy: 'same-site' },
    referrerPolicy: { policy: 'no-referrer' },
    hsts: env.NODE_ENV === 'production'
      ? { maxAge: 31_536_000, includeSubDomains: true }
      : false,
  }));
  // CORS: explicit allowlist from env only. Wildcards/malformed origins are
  // dropped by corsAllowlist(); empty allowlist = no cross-origin access.
  const origins = corsAllowlist(env);
  app.enableCors({
    origin: origins.length ? origins : false,
    credentials: origins.length > 0,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'x-correlation-id'],
    exposedHeaders: ['x-correlation-id'],
    maxAge: 600,
  });
  // Body size limits (multipart uploads keep their own per-module limits).
  app.useBodyParser('json', { limit: env.BODY_LIMIT_BYTES });
  app.useBodyParser('urlencoded', { limit: env.BODY_LIMIT_BYTES, extended: true });
  // Rate limiting: ThrottlerGuard is registered globally in AppModule
  // (see src/common/rate-limit/rate-limit.config.ts for its honest limits).
  // Correlation ids, metrics and the Sentry-wired exception filter are
  // registered by ObservabilityModule.
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());

  if (env.NODE_ENV !== 'production') {
    const swagger = new DocumentBuilder()
      .setTitle('LINGORA API')
      .setDescription('English-learning platform API (modular monolith)')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swagger));
  }

  // Bind 0.0.0.0 explicitly: free PaaS (Render) routes to PORT on all
  // interfaces; default listen can bind IPv6-only in some containers.
  await app.listen(env.PORT, '0.0.0.0');

  // Single-service free hosting: optionally consume BullMQ queues in this
  // process (no separate worker service). Guarded: without REDIS_URL it
  // logs and skips instead of crashing the API.
  if (env.RUN_WORKER_IN_PROCESS && !shouldRunWorkerInProcess(env)) {
    console.warn('RUN_WORKER_IN_PROCESS=true but REDIS_URL is unset; workers NOT started');
  } else if (shouldRunWorkerInProcess(env)) {
    const { startWorkers } = await import('./worker');
    const handle = await startWorkers();
    console.log(`In-process BullMQ workers started: ${handle.queues.join(', ')}`);
    const stop = (): void => { void handle.close(); };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
  }
}
void bootstrap();
