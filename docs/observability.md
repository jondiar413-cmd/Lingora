# Observability (monitoring, logging, tracing)

Status: implemented as thin, dependency-light adapters. Everything is
**env-configured and honestly disabled when unset** — no fake "reported /
traced / scraped" success anywhere.

## Sentry (error reporting) — API, mobile, CMS

| App | Env var | Code |
|---|---|---|
| API | `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` | `apps/api/src/common/observability/sentry.service.ts` |
| Mobile | `EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_SENTRY_ENVIRONMENT` | `apps/mobile/src/lib/observability.ts` |
| CMS | `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | `apps/cms/lib/observability.ts` |

- No Sentry SDK is installed (heavy tree; build risk in this environment).
  The adapters speak Sentry's public envelope ingest API directly.
- DSN unset → capture calls return `false`, nothing is sent.
  DSN malformed → disabled with reason `invalid_dsn` (API logs a warning).
- API: the global exception filter reports **5xx only** (4xx are client
  errors), fire-and-forget, with correlation id + method/path/status.
- Mobile: `initObservability()` (called in `app/_layout.tsx`) installs a
  global JS error handler that reports then chains to the previous handler.
- CMS: `app/error.tsx` boundary reports and shows a generic retry screen.
- **PII scrubbing** (`pii-scrub.ts` / per-app equivalents): emails, bearer
  tokens, JWTs, API-key shapes, URL credentials, phone numbers and
  credential-shaped object keys are redacted before anything leaves the
  process. No user email/IP/headers/body are attached (`sendDefaultPii`
  equivalent is off).
- DSNs are public ingest identifiers, but still config, not code: env only.
- Upgrade path: `@sentry/node` / `@sentry/react-native` / `@sentry/nextjs`
  behind the same interfaces when source maps, native crashes or
  performance tracing are wanted. Mobile SDK needs a dev build (not Expo Go).

## Prometheus metrics + health (API)

- `GET /api/v1/health/live` — liveness, dependency-free (200).
- `GET /api/v1/health/ready` — readiness: real DB probe (`SELECT 1`),
  Redis `ok` / `disabled` (REDIS_URL unset) / `error`; 503 when not ready.
  Sentry state is reported as `configured`/`disabled`.
- `GET /api/v1/metrics` — Prometheus text format from real in-process
  counters: `lingora_http_requests_total{method,route,status}`,
  `lingora_http_request_duration_seconds` histogram,
  `lingora_ai_requests_total{feature}`, `lingora_ai_tokens_total`,
  `lingora_queue_jobs_enqueued_total`, `lingora_queue_jobs_dropped_total`,
  `lingora_queue_depth`, process uptime/RSS.
  - Auth: `METRICS_TOKEN` (Bearer or `x-metrics-token`). **Required in
    production** — without it the endpoint returns 503 rather than exposing
    operational data. Optional in development for local Prometheus.
  - Honest limits: counters are per-process (reset on restart; Prometheus
    `sum(rate(...))` aggregates across instances). `lingora_queue_depth`
    is enqueued-minus-worker-reported-completions in this process — an
    **upper bound** until BullMQ workers exist and call
    `MetricsService.recordQueueCompleted()`. AI counters increment where
    `AiUsage` rows are persisted (chat/feedback/stt/tts).

## Grafana + Prometheus (local stack)

```bash
docker compose -f infra/docker-compose.yml --profile apps --profile monitoring up -d
# Prometheus http://localhost:9090   Grafana http://localhost:3002
```

- `infra/monitoring/prometheus.yml` scrapes `api:3000/api/v1/metrics`
  (production: add the Bearer credentials file shown in that file).
- Dashboard `infra/monitoring/grafana/dashboards/lingora-api.json`
  ("LINGORA API — Overview", 11 panels) is auto-provisioned.
- Grafana admin password default is **local-dev only**
  (`GRAFANA_ADMIN_PASSWORD`); never expose this stack publicly as-is.

## Structured logs + correlation ids

- Every request gets a correlation id (sane inbound `x-correlation-id` /
  `x-request-id` honoured, else UUID): echoed in the response header,
  included in error envelopes, attached to pino JSON log lines via
  AsyncLocalStorage, and tagged on Sentry events.
- Log messages are PII-scrubbed; credential-shaped fields are redacted.
  Still never log user content/tokens in the first place.

## OpenTelemetry

- Bootstrap interface in `apps/api/src/common/observability/tracing.ts`;
  app code should use `getTracer()`, never `@opentelemetry/*` directly.
- `OTEL_EXPORTER_OTLP_ENDPOINT` unset → disabled (`endpoint_unset`).
  Endpoint set but SDK not installed → disabled (`sdk_not_installed`),
  logged clearly; requests are unaffected. Nothing claims traces exist.
- To enable: install `@opentelemetry/sdk-node`,
  `@opentelemetry/exporter-trace-otlp-http` (and optionally
  auto-instrumentations), set the endpoint + `OTEL_SERVICE_NAME`, and run
  an OTel collector. Span attributes are scrubbed.

## Alerting (external, not yet configured)

Recommended first alerts once Prometheus runs in staging/production:
5xx ratio > 2% for 10m, p95 latency > 2s for 10m, `up{job="lingora-api"} == 0`,
queue dropped rate > 0 (Redis misconfiguration), AI provider error spike.
Alertmanager + paging integration is an external step.
