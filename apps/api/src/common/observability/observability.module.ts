import { Global, MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ApiExceptionFilter } from '../errors/api-error';
import { correlationMiddleware } from './correlation';
import { HealthController } from './health.controller';
import { MetricsInterceptor } from './metrics.interceptor';
import { MetricsService } from './metrics.service';
import { SentryService } from './sentry.service';

/**
 * Global observability: correlation ids on every request, HTTP metrics,
 * health/readiness + Prometheus endpoints, and the exception filter wired
 * to Sentry (scrubbed, disabled when SENTRY_DSN is unset).
 */
@Global()
@Module({
  controllers: [HealthController],
  providers: [
    MetricsService,
    SentryService,
    { provide: APP_INTERCEPTOR, useClass: MetricsInterceptor },
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
  ],
  exports: [MetricsService, SentryService],
})
export class ObservabilityModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(correlationMiddleware).forRoutes('*');
  }
}
