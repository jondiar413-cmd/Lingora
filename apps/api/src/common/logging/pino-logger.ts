import { LoggerService } from '@nestjs/common';
import pino, { Logger } from 'pino';
import { getCorrelationId } from '../observability/correlation';
import { scrubString } from '../observability/pii-scrub';

/**
 * Structured JSON logging via pino.
 * Every line carries `correlationId` (when inside a request) so logs,
 * error envelopes and Sentry events join up. Messages are PII-scrubbed and
 * credential-shaped fields are redacted — secrets/tokens/user content must
 * still never be passed to the logger in the first place.
 */
export class PinoLogger implements LoggerService {
  private readonly logger: Logger = pino({
    level: process.env.LOG_LEVEL ?? 'info',
    base: { service: 'lingora-api' },
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'refreshToken',
      'accessToken',
      'AI_API_KEY',
      '*.password',
      '*.refreshToken',
      '*.accessToken',
      '*.authorization',
      '*.cookie',
    ],
    mixin: () => {
      const correlationId = getCorrelationId();
      return correlationId ? { correlationId } : {};
    },
  });

  private clean(message: unknown): string {
    return scrubString(String(message));
  }

  log(message: unknown, context?: string): void { this.logger.info({ context }, this.clean(message)); }
  error(message: unknown, trace?: string, context?: string): void {
    this.logger.error({ context, trace: trace ? scrubString(trace) : trace }, this.clean(message));
  }
  warn(message: unknown, context?: string): void { this.logger.warn({ context }, this.clean(message)); }
  debug(message: unknown, context?: string): void { this.logger.debug({ context }, this.clean(message)); }
  verbose(message: unknown, context?: string): void { this.logger.trace({ context }, this.clean(message)); }
}
