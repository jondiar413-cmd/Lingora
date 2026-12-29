# Environment matrix — every variable, where it goes, what breaks without it

Source of truth for the API contract: `apps/api/src/common/config/env.ts`
(Zod schema, parsed lazily, fails fast). CMS/mobile variables come from
`grep NEXT_PUBLIC_ apps/cms` / `grep EXPO_PUBLIC_ apps/mobile`. Push
variables are read directly from `process.env` in
`apps/api/src/modules/notifications/notification-preferences.service.ts`
(not yet folded into the Zod schema — noted honestly below).

Companion docs: [deployment-fa.md](deployment-fa.md) (Persian step-by-step
hosting guide), [ai-gateway.md](ai-gateway.md),
[observability.md](observability.md),
[security-privacy.md](security-privacy.md).

## The three rules that matter most

1. **Secrets live only server-side** — in the hosting provider's secret
   manager / dashboard, or in `infra/.env.production` on the server
   (chmod 600, never committed). Never in git, never in chat, never in the
   mobile app or CMS client bundle.
2. **`NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` are public and build-time.** They
   are baked into the CMS JS bundle / mobile app bundle when built.
   Changing one requires a rebuild + redeploy (CMS) or a new EAS build
   (mobile). Anything secret placed there is published to every user.
3. **Optional integrations fail honestly.** When a provider's variables are
   incomplete, its endpoints return `503` with a `*_NOT_CONFIGURED` code —
   the API never fakes a charge, a sent email, an AI reply, or a push.

Legend — **Where**: `secret manager` = hosting dashboard / secret manager
(or server-only `infra/.env.production` on a VPS); `plain env` = non-secret
server environment; `build-time public` = set before building CMS/mobile.
**Class**: `secret` = must never be exposed; `public` = safe to expose;
`internal` = not a credential, but server-side only anyway.

## API — core (required to boot)

The API refuses to start (Zod fail-fast) if `DATABASE_URL` is empty or a
JWT secret is shorter than 32 characters. Everything else has a default.

| Variable | Required? | Class | Where | Example / generation | If unset / wrong |
|---|---|---|---|---|---|
| `NODE_ENV` | Required in prod | internal | plain env | `production` | Defaults to `development`: `/metrics` is open without a token, dev-logger mail/SMS may log. Always set `production` when deployed. |
| `PORT` | Optional | internal | plain env | `3000` (default) | API listens on 3000. On PaaS, use the port the platform injects. |
| `DATABASE_URL` | **Required** | **secret** (contains password) | secret manager | `postgresql://lingora:<password>@postgres:5432/lingora?schema=public` — managed DB: add `?sslmode=require` if the provider requires TLS. URL-encode special chars in the password (`@` → `%40`, etc.). | API does not boot. Wrong host/password → `/api/v1/health/ready` returns 503 (`database: error`). |
| `REDIS_URL` | Optional in code, **required in practice** | **secret** if it has a password | secret manager | `redis://:<password>@redis:6379/0` · TLS managed Redis: `rediss://:<password>@<host>:<port>/0` · local dev: `redis://localhost:6379` | API boots, readiness reports `redis: disabled`, but BullMQ jobs (push, privacy purge, media/AI background jobs) are **dropped loudly** (logged + counted), never queued. Set it in any real deployment; the worker needs it too. |
| `JWT_ACCESS_SECRET` | **Required** (≥32 chars) | **secret** | secret manager | Generate: `openssl rand -base64 48` | API does not boot if missing/short. Rotating it invalidates all access tokens (users re-login / refresh). |
| `JWT_REFRESH_SECRET` | **Required** (≥32 chars) | **secret** | secret manager | Generate **separately**: run `openssl rand -base64 48` again — must differ from the access secret | API does not boot if missing/short. Rotating it invalidates all refresh tokens (everyone must log in again). |
| `JWT_ACCESS_TTL_SECONDS` | Optional | internal | plain env | `900` (default, 15 min) | Default applies. |
| `JWT_REFRESH_TTL_SECONDS` | Optional | internal | plain env | `2592000` (default, 30 days) | Default applies. |
| `CORS_ORIGINS` | Required for CMS in prod | public | plain env | `https://cms.example.com` — comma-separated exact origins, no trailing slash, no path | Empty = **no cross-origin browser access** (fails closed; `*` and malformed origins are dropped, never reflected). CMS login/API calls from the browser fail. Mobile apps are not affected by CORS. |
| `BODY_LIMIT_BYTES` | Optional | internal | plain env | `1048576` (default, 1 MiB JSON/urlencoded; uploads use multipart limits) | Default applies. |
| `TRUST_PROXY` | Optional | internal | plain env | `true` only behind a trusted reverse proxy (Caddy/nginx/PaaS) | Default `false`. Behind a proxy without it, `req.ip`/rate limits see the proxy IP. Setting it `true` with **no** proxy lets clients spoof `X-Forwarded-For` — only set it when a proxy you control is really in front. |
| `ACCOUNT_DELETION_GRACE_DAYS` | Optional | internal | plain env | `30` (default, 0–90) | Default applies. |
| `CONSENT_POLICY_VERSION` | Optional | public | plain env | `2026-01-draft` (default) — bump when privacy/terms text changes | Default applies; consents are recorded against the draft version. |

The BullMQ **worker** process uses the same environment as the API (at
minimum `DATABASE_URL`, `REDIS_URL`, `NODE_ENV`, plus whichever provider
vars its jobs need: push, mail/SMS, AI). Give it the identical secret set;
do not invent worker-only copies of secrets.

## API — AI Gateway (bynara / NaraRouter, verified live)

All three of `AI_API_KEY` + `AI_BASE_URL` + `AI_MODEL` are required
together; the API boots without them and AI endpoints return
`503 AI_NOT_CONFIGURED` (chat, streaming, feedback). The provider was
verified with a real model-list + chat call on 2026-12-29.

| Variable | Required? | Class | Where | Example / generation | If unset |
|---|---|---|---|---|---|
| `AI_PROVIDER` | Optional | internal | plain env | `openai-compatible` (default) | Default applies. |
| `AI_BASE_URL` | For AI features | public | plain env | `https://router.bynara.id/v1` | AI disabled → `503 AI_NOT_CONFIGURED`; `GET /api/v1/ai/status` (authenticated) reports `configured: false`. |
| `AI_MODEL` | For AI features | public | plain env | `mistral-medium-free` | Same as above. |
| `AI_API_KEY` | For AI features | **secret** | **secret manager only — the account owner types/pastes it themselves in the hosting dashboard** | No example, ever. The key lives in Secure Vault / the hosting secret manager. Never in chat, git, `infra/.env.production` committed anywhere, mobile, or CMS. | Same `503 AI_NOT_CONFIGURED`. A wrong/rotated key surfaces as provider 401 mapped to an honest gateway error — check `ai/status` first, then provider dashboard. |

> Any AI key that was ever pasted into chat or another non-secret place
> must be treated as compromised and rotated at the provider before use
> (this rotation has already been done for the current key — keep it that
> way: new key goes straight into the secret manager).

## API — Speech STT/TTS (server-side only)

Each of STT and TTS is configured only when its provider is
`openai-compatible`/`openai` **and** base URL + key + model are all set;
otherwise `503 SPEECH_NOT_CONFIGURED`. On-device TTS in the mobile app and
the pure pronunciation-scoring endpoint (`POST /speech/assess`) work
regardless.

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `STT_PROVIDER` | Optional | internal | plain env | `openai-compatible` (default) | Unknown provider value = STT treated as unconfigured. |
| `STT_BASE_URL` | For server STT | public | plain env | Provider's OpenAI-compatible base URL | `503 SPEECH_NOT_CONFIGURED` on transcribe. |
| `STT_API_KEY` | For server STT | **secret** | secret manager | — | Same 503. |
| `STT_MODEL` | For server STT | public | plain env | Provider's transcription model id | Same 503. |
| `TTS_PROVIDER` | Optional | internal | plain env | `openai-compatible` (default) | Unknown provider value = TTS unconfigured. |
| `TTS_BASE_URL` | For server TTS | public | plain env | Provider's OpenAI-compatible base URL | `503 SPEECH_NOT_CONFIGURED` on synthesize. |
| `TTS_API_KEY` | For server TTS | **secret** | secret manager | — | Same 503. |
| `TTS_MODEL` | For server TTS | public | plain env | Provider's speech model id | Same 503. |
| `TTS_VOICE` | Optional | public | plain env | Provider voice id | Provider default voice. |

## API — Mail / SMS

Defaults are `dev-logger`: logs server-side in non-production, **never
claims delivery**. Real sending needs a real provider value plus
credentials. Until then, email verification / password-reset / phone-OTP
messages are not actually delivered — do not launch auth flows that depend
on them.

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `MAIL_PROVIDER` | Optional | internal | plain env | `dev-logger` (default) → set to your SMTP provider mode | Mail not delivered (honest unconfigured provider). |
| `MAIL_FROM` | For real mail | public | plain env | `LINGORA <no-reply@example.com>` | `isMailConfigured` false → no delivery. |
| `SMTP_HOST` | For real mail | internal | plain env | `smtp.example.com` | No delivery. |
| `SMTP_PORT` | Optional | internal | plain env | `587` | Provider default handling; set explicitly for your SMTP service. |
| `SMTP_USER` | For real mail | internal | plain env / secret manager | SMTP username | Auth to SMTP likely fails. |
| `SMTP_PASS` | For real mail | **secret** | secret manager | — | Auth to SMTP fails; no delivery. |
| `SMS_PROVIDER` | Optional | internal | plain env | `dev-logger` (default) → real provider name | SMS/OTP not delivered. |
| `SMS_FROM` | For real SMS | public | plain env | Sender id / number from provider | Provider may reject sends. |
| `SMS_API_KEY` | For real SMS | **secret** | secret manager | — | `isSmsConfigured` false → no delivery. |

## API — OAuth (Google / Apple sign-in)

A provider is "configured" only when its client id (token audience) is
set; otherwise that sign-in returns `503` — never a faked login. Client
ids are identifiers, not credentials, but keep them server-side anyway.

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `GOOGLE_CLIENT_ID` | For Google sign-in | internal | plain env | OAuth client id from Google Cloud console | Google sign-in `503`, status reports `configured: false`. |
| `APPLE_CLIENT_ID` | For Apple sign-in | internal | plain env | Apple Services ID / bundle audience | Apple sign-in `503`. |

## API — Payments (each provider independent; unset = `503 PAYMENTS_NOT_CONFIGURED`)

No fake charges or receipts are ever produced. A provider turns on only
when **all** of its required vars are set (see `isAppleIapConfigured` /
`isGooglePlayConfigured` / `isStripeConfigured` in `env.ts`).

### Apple App Store (IAP validation + Server Notifications V2)

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `APPLE_IAP_ISSUER_ID` | For Apple IAP | internal | plain env | Issuer id from App Store Connect | Apple provider disabled → 503. |
| `APPLE_IAP_KEY_ID` | For Apple IAP | internal | plain env | Key id of the `.p8` key | Disabled → 503. |
| `APPLE_IAP_PRIVATE_KEY` | For Apple IAP | **secret** | secret manager | Contents of the `.p8` PEM (escape newlines as your platform requires) | Disabled → 503. Never commit the `.p8` file (gitignored). |
| `APPLE_IAP_BUNDLE_ID` | For Apple IAP | public | plain env | `com.example.lingora` (final bundle id) | Disabled → 503. |
| `APPLE_IAP_ENVIRONMENT` | Optional | internal | plain env | `production` (default) or `sandbox` | Defaults to production — sandbox receipts will not validate. |
| `APPLE_IAP_PRODUCT_ID_PREMIUM` | For premium product | public | plain env | Product id from App Store Connect | Premium product cannot be matched/granted. |

### Google Play (subscription validation + RTDN)

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `GOOGLE_PLAY_PACKAGE_NAME` | For Google Play billing | public | plain env | `com.example.lingora` | Google provider disabled → 503. |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL` | For Google Play billing | internal | plain env | Service-account email from Google Cloud | Disabled → 503. |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY` | For Google Play billing | **secret** | secret manager | PEM private key of the service account | Disabled → 503. Never commit the service-account JSON (gitignored). |
| `GOOGLE_PLAY_PRODUCT_ID_PREMIUM` | For premium product | public | plain env | Subscription product id from Play Console | Premium product cannot be matched/granted. |
| `GOOGLE_PLAY_RTDN_VERIFICATION_TOKEN` | For RTDN webhooks | **secret** | secret manager | `openssl rand -base64 32` (shared token you also configure on the Pub/Sub push endpoint) | RTDN notifications cannot be trusted/accepted; entitlement changes rely on receipt verify/restore. |

### Stripe (web checkout + webhooks)

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `STRIPE_SECRET_KEY` | For Stripe | **secret** | secret manager | Live/test secret key from Stripe dashboard (never a publishable key here) | Stripe disabled → 503. |
| `STRIPE_WEBHOOK_SECRET` | For Stripe webhooks | **secret** | secret manager | Signing secret of the webhook endpoint in Stripe dashboard | Webhook signatures cannot be verified — do not grant entitlements from unverified webhooks. |
| `STRIPE_PRICE_ID_PREMIUM_MONTHLY` | One of monthly/yearly | public | plain env | Price id from Stripe dashboard | That billing period unavailable; both empty → Stripe disabled. |
| `STRIPE_PRICE_ID_PREMIUM_YEARLY` | One of monthly/yearly | public | plain env | Price id from Stripe dashboard | Same as above. |
| `STRIPE_SUCCESS_URL` | For Stripe | public | plain env | `https://example.com/billing/success` | Stripe disabled → 503. |
| `STRIPE_CANCEL_URL` | For Stripe | public | plain env | `https://example.com/billing/cancel` | Stripe disabled → 503. |

## API — Push notifications (read from `process.env`, not yet in the Zod schema)

In-app notifications and local on-device reminders work without any of
these. Server push **delivery** is configured only per the table; token
registration still stores tokens and honestly reports
`deliveryConfigured: false`.

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `PUSH_PROVIDER` | For server push | internal | plain env | `expo` \| `fcm` \| `apns` | No server push delivery (`deliveryConfigured: false`). Unknown value = same. |
| `EXPO_PUSH_ACCESS_TOKEN` | Optional with `expo` | **secret** | secret manager | Expo access token (enhanced push security) | Expo push still configured; token only required if enabled in Expo project settings. |
| `FCM_PROJECT_ID` | With `fcm` | internal | plain env | Firebase project id | FCM delivery unconfigured. |
| `FCM_SERVICE_ACCOUNT_JSON` | With `fcm` | **secret** | secret manager | Service-account JSON (single-line/escaped per platform) | FCM delivery unconfigured. |
| `APNS_KEY_ID` | With `apns` | internal | plain env | APNs auth key id | APNs delivery unconfigured. |
| `APNS_TEAM_ID` | With `apns` | internal | plain env | Apple Developer team id | APNs delivery unconfigured. |
| `APNS_PRIVATE_KEY` | With `apns` | **secret** | secret manager | `.p8` PEM contents | APNs delivery unconfigured. |

Mobile also needs a real EAS `projectId` (currently a placeholder in
`apps/mobile/app.json`) before Expo push tokens can be issued — that is
app config, not an env var.

## API — Observability (Sentry / OpenTelemetry / Prometheus)

All optional and honestly disabled when unset. See
[observability.md](observability.md).

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `SENTRY_DSN` | Optional | public ingest id (env-only anyway) | plain env | DSN from Sentry project settings | Sentry disabled; readiness reports `sentry: disabled`. Errors only in logs. |
| `SENTRY_ENVIRONMENT` | Optional | public | plain env | `production` | Sentry default environment. |
| `SENTRY_RELEASE` | Optional | public | plain env | Release/version string (e.g. git SHA) | No release tagging in Sentry. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Optional | internal | plain env | `http://otel-collector:4318` | Tracing disabled. Note: endpoint alone is not enough — the OTel SDK must also be installed (see `src/common/observability/tracing.ts`). |
| `OTEL_SERVICE_NAME` | Optional | internal | plain env | `lingora-api` (default) | Default applies. |
| `METRICS_TOKEN` | **Required in production** for `/metrics` | **secret** | secret manager | `openssl rand -base64 32` | In production `GET /api/v1/metrics` returns `503 METRICS_NOT_CONFIGURED` (refuses unauthenticated scrapes). In dev it is open. Prometheus must send `Authorization: Bearer <token>` (or `x-metrics-token`). |

## CMS (`apps/cms`, Next.js, port 3001)

All CMS vars are `NEXT_PUBLIC_*`: **public, baked in at build time**. The
CMS image/build must receive them as build args/env **before** `next
build`; changing them later requires rebuilding the CMS. No secrets here,
ever. (The CMS keeps its access token in `sessionStorage` — see the
hardening note in `apps/cms/lib/api.ts`; keep the CMS on a restricted
network/VPN until the httpOnly-cookie BFF lands.)

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | **Required in prod** | public | build-time public | `https://api.example.com` — base URL **without** `/api/v1`, no trailing slash | Falls back to `http://localhost:3000` → CMS cannot reach the production API from editors' browsers. |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional | public ingest id | build-time public | DSN from Sentry | CMS error reporting disabled (error boundary still works). |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | Optional | public | build-time public | `production` | Default environment label. |

Remember the matching server-side half: the CMS origin must be listed in
the API's `CORS_ORIGINS`.

## Mobile (`apps/mobile`, Expo)

All mobile vars are `EXPO_PUBLIC_*`: **public, baked into the app bundle
at EAS build time**. Changing one means a new build (and store review for
store builds). There is deliberately **no** AI/provider key variable —
all AI calls go through the backend AI Gateway.

| Variable | Required? | Class | Where | Example | If unset |
|---|---|---|---|---|---|
| `EXPO_PUBLIC_API_URL` | **Required for release builds** | public | build-time public (EAS env / `eas.json` profile) | `https://api.example.com` — base URL **without** `/api/v1`, no trailing slash. Local: Android emulator `http://10.0.2.2:3000` | Falls back to `http://localhost:3000` → release app cannot reach the API. Replace the `*.lingora.example` placeholders in `apps/mobile/eas.json` with the real domain before building. |
| `EXPO_PUBLIC_SENTRY_DSN` | Optional | public ingest id | build-time public | DSN from Sentry | Crash reporting disabled. |
| `EXPO_PUBLIC_SENTRY_ENVIRONMENT` | Optional | public | build-time public | `production` | Default environment label. |

## Infra / Docker Compose

Local development (`infra/docker-compose.yml`) has **local-dev-only
default credentials** so a fresh clone runs with zero setup — never reuse
them outside your machine. Production uses
`infra/docker-compose.prod.yml` with `infra/.env.production` (created from
the example shipped with the deployment package; server-only, chmod 600,
never committed). The example file is the source of truth for any
infra-only names the production compose file introduces (domain/TLS,
image tags); the variables below are the ones the repo already uses.

| Variable | Required? | Class | Where | Example / generation | If unset |
|---|---|---|---|---|---|
| `POSTGRES_USER` | Prod: set explicitly | internal | plain env (`infra/.env.production`) | `lingora` | Local compose default `lingora`. Must match the user inside `DATABASE_URL`. |
| `POSTGRES_PASSWORD` | **Required in prod** | **secret** | secret manager / `infra/.env.production` | `openssl rand -base64 32` (URL-encode it inside `DATABASE_URL` if it contains special chars — or generate URL-safe: `openssl rand -hex 32`) | Local-dev default is used locally — **unacceptable in production**. Mismatch with `DATABASE_URL` → API cannot connect, readiness 503. |
| `POSTGRES_DB` | Prod: set explicitly | internal | plain env | `lingora` | Local default `lingora`. Must match the database inside `DATABASE_URL`. |
| `POSTGRES_PORT` | Local only | internal | plain env | `5432` | Local default. In production Postgres must **not** be published to the internet at all (compose-internal only, or managed DB with private networking). |
| `REDIS_PORT` | Local only | internal | plain env | `6379` | Local default. Same rule: never expose Redis publicly; require a password (`REDIS_URL` carries it) even on private networks. |
| `API_PORT` | Optional | internal | plain env | `3000` | Local default 3000. In prod, only the reverse proxy (80/443) is public; API/CMS ports stay internal. |
| `CMS_PORT` | Optional | internal | plain env | `3001` | Local default 3001. |
| `GRAFANA_ADMIN_USER` | If monitoring profile runs | internal | plain env | `admin` | Local default `admin`. |
| `GRAFANA_ADMIN_PASSWORD` | **Required if Grafana runs** | **secret** | secret manager / `infra/.env.production` | `openssl rand -base64 24` | Local-dev default — never expose Grafana publicly with it; keep Grafana behind VPN/SSH tunnel or strong auth + TLS. |
| `GRAFANA_PORT` / `PROMETHEUS_PORT` | Local/monitoring only | internal | plain env | `3002` / `9090` | Local defaults. Do not publish Prometheus/Grafana to the internet. |

| `DOMAIN` | **Required in prod compose** | public | plain env (`infra/.env.production`) | `example.com` — DNS for `api.$DOMAIN` and `cms.$DOMAIN` must point at the host | Caddy cannot route/issue TLS for the api/cms subdomains. |
| `ACME_EMAIL` | **Required in prod compose** | internal | plain env | Admin email for Let's Encrypt expiry notices | TLS certificate issuance/renewal notices have nowhere to go; issuance may fail. |
| `REDIS_PASSWORD` | **Required in prod compose** | **secret** | secret manager / `infra/.env.production` | `openssl rand -hex 32` (hex = URL-safe; compose builds `REDIS_URL` from it) | Redis runs without auth or API/worker cannot authenticate. In the prod compose path you set this **instead of** writing `REDIS_URL` by hand. |
| `API_IMAGE` | Optional | internal | plain env | GHCR tag, e.g. `ghcr.io/<owner>/lingora-api:<git-sha>` | Defaults to the locally built `lingora-api:latest`. Set explicit tags for rollback. |
| `CMS_IMAGE` | Optional | internal | plain env | GHCR tag, e.g. `ghcr.io/<owner>/lingora-cms:<git-sha>` | Defaults to locally built `lingora-cms:latest`. |
| `BACKUP_DIR` | Optional | internal | plain env | Directory `infra/scripts/backup.sh` writes to | Script default applies; point it at a backed-up/off-host-synced location. |
| `BACKUP_RETENTION_DAYS` | Optional | internal | plain env | e.g. `14` | Script default applies; too small = old backups pruned before you notice corruption. |

In the single-VPS compose path, `DATABASE_URL`/`REDIS_URL` are **built by
`infra/docker-compose.prod.yml`** from `POSTGRES_*`/`REDIS_PASSWORD`, so
they are intentionally not set in `infra/.env.production`. On PaaS or with
managed Postgres/Redis, set `DATABASE_URL`/`REDIS_URL` directly instead
(see the API core table).

Deployment-package files that consume these variables (created alongside
this doc): `infra/docker-compose.prod.yml`,
`infra/scripts/backup.sh`, `infra/scripts/restore.sh`,
`infra/scripts/migrate-seed.sh`, `infra/scripts/smoke-test.sh`,
`.github/workflows/deploy.yml`, and the app Dockerfiles
(`apps/api/Dockerfile`, `apps/cms/Dockerfile`). CI/CD secrets (registry
credentials, SSH keys, etc.) belong in the GitHub Actions secret store —
never in workflow YAML.

## Minimal production set (the short list)

To boot a real deployment with AI on, you must set at least:

```text
NODE_ENV=production
DATABASE_URL=postgresql://…            (secret manager)
REDIS_URL=redis://:<password>@redis:6379/0      (secret manager)
JWT_ACCESS_SECRET=…                    (openssl rand -base64 48)
JWT_REFRESH_SECRET=…                   (openssl rand -base64 48, different)
CORS_ORIGINS=https://cms.example.com
AI_PROVIDER=openai-compatible
AI_BASE_URL=https://router.bynara.id/v1
AI_MODEL=mistral-medium-free
AI_API_KEY=…                           (owner enters it in the dashboard)
METRICS_TOKEN=…                        (openssl rand -base64 32)
TRUST_PROXY=true                       (only behind Caddy/nginx/PaaS proxy)
NEXT_PUBLIC_API_URL=https://api.example.com    (CMS build time)
EXPO_PUBLIC_API_URL=https://api.example.com    (mobile EAS build time)
POSTGRES_PASSWORD=…                    (strong, matches DATABASE_URL)
```

Everything else in this matrix turns on one honest feature at a time.
