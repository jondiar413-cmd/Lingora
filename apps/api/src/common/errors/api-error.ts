import {
  ArgumentsHost, CallHandler, Catch, ExceptionFilter, ExecutionContext,
  HttpException, HttpStatus, Injectable, NestInterceptor, Optional,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { getCorrelationId } from '../observability/correlation';
import { SentryService } from '../observability/sentry.service';

/** Throw this for domain errors with a stable machine-readable code. */
export class ApiError extends HttpException {
  constructor(readonly code: string, message: string, status: HttpStatus = HttpStatus.BAD_REQUEST) {
    super({ code, message }, status);
  }
}

/** Success envelope: { data: ... }. Keeps client parsing uniform. */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((data: unknown) => {
      // SSE / manually-written responses (@Res) are already on the wire.
      const res = ctx.switchToHttp().getResponse();
      if (res?.headersSent || res?.writableEnded) return data;
      return { data: data ?? null };
    }));
  }
}

/**
 * Error envelope: { error: { code, message, details?, correlationId } }.
 * Never leaks stacks. 5xx errors are reported to Sentry (PII-scrubbed,
 * no-op when SENTRY_DSN is unset); 4xx are client errors, not incidents.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  constructor(@Optional() private readonly sentry?: SentryService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const res = http.getResponse();
    const req = http.getRequest<{ method?: string; url?: string; correlationId?: string }>();
    const status = exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const body = exception instanceof HttpException ? exception.getResponse() : null;
    const shaped = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
    const correlationId = req?.correlationId ?? getCorrelationId();
    if (status >= 500 && this.sentry) {
      // Fire-and-forget: reporting must never delay or break the response.
      void this.sentry.captureException(exception, {
        method: req?.method,
        path: req?.url?.split('?')[0],
        status,
      });
    }
    res.status(status).json({
      error: {
        code: typeof shaped.code === 'string' ? shaped.code : status === 500 ? 'INTERNAL_ERROR' : 'HTTP_ERROR',
        message: typeof shaped.message === 'string' ? shaped.message
          : typeof body === 'string' ? body : 'Unexpected error',
        ...(shaped.details !== undefined ? { details: shaped.details } : {}),
        ...(correlationId ? { correlationId } : {}),
      },
    });
  }
}
