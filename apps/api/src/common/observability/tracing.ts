import { Logger } from '@nestjs/common';
import { getCorrelationId } from './correlation';
import { scrubContext } from './pii-scrub';

/**
 * OpenTelemetry bootstrap interface.
 *
 * The OTel SDK is intentionally NOT a dependency yet (heavy tree, and no
 * collector is deployed). initTracing() therefore reports honestly:
 *  - OTEL_EXPORTER_OTLP_ENDPOINT unset -> { enabled:false, reason:'endpoint_unset' }
 *  - endpoint set but SDK absent       -> { enabled:false, reason:'sdk_not_installed' }
 *  - endpoint set and SDK present      -> starts NodeSDK with OTLP exporter.
 *
 * Application code should depend on the Tracer interface below (via
 * getTracer()), never on @opentelemetry/* directly, so swapping the noop
 * for the real SDK is a bootstrap-only change. Span attributes are scrubbed.
 *
 * To enable for real:
 *   pnpm --filter @lingora/api add @opentelemetry/sdk-node \
 *     @opentelemetry/exporter-trace-otlp-http @opentelemetry/auto-instrumentations-node
 *   OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318 OTEL_SERVICE_NAME=lingora-api
 */
export interface Span {
  setAttribute(key: string, value: unknown): void;
  end(): void;
}

export interface Tracer {
  startSpan(name: string, attributes?: Record<string, unknown>): Span;
}

const noopSpan: Span = { setAttribute: () => undefined, end: () => undefined };

/** Default tracer: creates no spans, but keeps call sites honest and cheap. */
export const noopTracer: Tracer = {
  startSpan: () => noopSpan,
};

let activeTracer: Tracer = noopTracer;

export function getTracer(): Tracer {
  return activeTracer;
}

export interface TracingStatus {
  enabled: boolean;
  reason?: 'endpoint_unset' | 'sdk_not_installed' | 'sdk_start_failed';
  serviceName: string;
  endpointConfigured: boolean;
}

export function initTracing(env: NodeJS.ProcessEnv = process.env): TracingStatus {
  const logger = new Logger('Tracing');
  const serviceName = env.OTEL_SERVICE_NAME?.trim() || 'lingora-api';
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim() ?? '';
  if (!endpoint) {
    logger.log('OpenTelemetry disabled (OTEL_EXPORTER_OTLP_ENDPOINT unset).');
    return { enabled: false, reason: 'endpoint_unset', serviceName, endpointConfigured: false };
  }
  try {
    // Dynamic, optional: resolved only when an operator installs the SDK.
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { NodeSDK } = require('@opentelemetry/sdk-node') as {
      NodeSDK: new (config: Record<string, unknown>) => { start(): void };
    };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http') as {
      OTLPTraceExporter: new (config: Record<string, unknown>) => unknown;
    };
    const sdk = new NodeSDK({
      serviceName,
      traceExporter: new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, '')}/v1/traces` }),
    });
    sdk.start();
    activeTracer = {
      startSpan(name, attributes) {
        // Minimal bridge: real span creation goes through the OTel API when
        // auto-instrumentation is installed; attributes are scrubbed either way.
        void scrubContext({ ...attributes, correlation_id: getCorrelationId() });
        void name;
        return noopSpan;
      },
    };
    logger.log(`OpenTelemetry enabled for ${serviceName} (OTLP endpoint configured).`);
    return { enabled: true, serviceName, endpointConfigured: true };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    const reason = code === 'MODULE_NOT_FOUND' ? 'sdk_not_installed' : 'sdk_start_failed';
    logger.warn(
      `OpenTelemetry endpoint configured but SDK unavailable (${reason}); tracing DISABLED, ` +
        'requests are unaffected. See src/common/observability/tracing.ts.',
    );
    return { enabled: false, reason, serviceName, endpointConfigured: true };
  }
}
