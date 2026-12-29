import {
  CallHandler, ExecutionContext, HttpException, Injectable, NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { MetricsService } from './metrics.service';

/**
 * Records real HTTP request counts + latency for every route, including
 * failures. Route labels use the matched Nest route pattern when available
 * (bounded cardinality), falling back to the id-normalised path.
 */
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = ctx.switchToHttp();
    const req = http.getRequest<{ method: string; url: string; route?: { path?: string } }>();
    const started = process.hrtime.bigint();
    const record = (status: number) => {
      const seconds = Number(process.hrtime.bigint() - started) / 1e9;
      const route = req.route?.path ?? req.url;
      this.metrics.recordHttpRequest(req.method, route, status, seconds);
    };
    return next.handle().pipe(
      tap({
        next: () => record(http.getResponse<{ statusCode?: number }>().statusCode ?? 200),
        error: (err: unknown) =>
          record(err instanceof HttpException ? err.getStatus() : 500),
      }),
    );
  }
}
