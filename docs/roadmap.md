# Roadmap

Levels: MVP **A1–B1** → full **A0–C2**. Each phase ships only when its exit
criteria are met; the blueprint status column is updated as items land.

## Phase 0/1 — Foundation (now)

Monorepo (pnpm/Turbo), design tokens, shared logic (CEFR, plans, tutors, SRS,
scoring), mobile + API skeletons, CMS skeleton, local infra, CI, docs.

**Exit:** fresh clone → `docker compose up` + `pnpm install` + `pnpm dev`
works; lint/typecheck/test green; no secrets in repo; design skills installed
and their scope honestly documented (design-system.md).

## Phase 2 — Core learning

Auth (JWT rotation, RBAC), courses A1–B1 with real authored content,
dictionary, dashboard/progress, personal studio + SRS flashcards, basic
gamification (XP/streaks), CMS draft/review/publish workflow, offline packs
+ sync for lessons/flashcards.

**Exit:** a learner can register, complete lessons online and offline, see
progress sync correctly, and content publishes through CMS review — in fa/en,
RTL/LTR, light/dark.

## Phase 3 — AI & speech

AI Gateway connected (provider chosen, key in Secure Vault), tutor personas
with quotas, listening exercises, TTS/STT, pronunciation feedback via queued
jobs (Python worker extension point if needed).

**Exit:** AI features degrade gracefully when the provider is down; quotas
enforced server-side; usage/cost logged; no key reachable from clients.

## Phase 4 — Community, exams & subscriptions

Community with report/block/moderation, exam center (timed, band scoring),
freemium billing via Apple/Google IAP + web payments, leaderboards/badges.

**Exit:** store-verified subscriptions grant/revoke entitlements correctly;
moderation queue operational; exam scores server-computed and auditable.

## Phase 5 — Scale & polish

A0 + B2–C2 content, performance/accessibility passes, observability
(logging, metrics, alerts, Sentry), data-retention/export/deletion flows
verified, store submission (privacy labels, review guidelines), load testing.

**Exit (final goal):** store-ready LINGORA — full A0–C2 ecosystem, honest
privacy/security posture, CI gates green, docs matching reality.

## Phase 2 status (2026-12-29)

Implemented: dual CJS/ESM builds for shared/design-tokens; auth completion
(sessions/devices, email verification + password reset tokens, Google/Apple
OAuth verification structure, phone OTP, mail/SMS provider interfaces);
mobile auth/placement screens + 401 refresh retry; A1–B1 starter seed
(`starter-v1`: 3 courses, 18 lessons, 24 vocabulary entries — starter units,
not the full curriculum); lesson completion + progress + next-lesson
recommendation; dictionary save → SRS flashcard; CMS login gating + RBAC
(viewer/editor/admin) + vocabulary CRUD + lesson edit with audit/versioning.

Verified: install with `--ignore-scripts` (lockfile committed); shared
10/10 + design-tokens 3/3 + mobile 16/16 + API 37/37 tests pass;
typecheck+build green for shared/design-tokens/mobile/CMS; Expo config OK.

Blocked in this environment: Prisma engine download repeatedly fails with
ECONNRESET, so `prisma generate`/`validate`, API typecheck (cascade from
ungenerated client), migration and seed execution still need an environment
where the engine download and a PostgreSQL database are available. Live
mail/SMS/OAuth need provider credentials; AI connection still needs
AI_BASE_URL/AI_MODEL + Secure Vault key.

## Phase 3 status (2026-12-29)

Implemented (everything that does not need the live model; adding env vars
turns it on): AI Gateway completion — conversation create/list/get/delete
per tutor, bounded context (20 messages + ~12k chars), SSE streaming
endpoint (`POST /ai/chat/stream`, persist+quota exactly once), per-plan
quota with quota object in every response, difficulty/level/scenario
composition (6 real-life scenarios), structured feedback modes (grammar
correction, naturalness, vocabulary, writing analysis, speaking assessment)
with server-side prompts + Zod-validated JSON and graceful parse fallback;
provider hardening (timeout, bounded retry/backoff on 429/5xx, error
mapping 429/502/503/504, request-id logging without content/secrets).
Mobile AI chat (tutor/scenario/difficulty/mode pickers, history, feedback
cards, quota indicator, honest offline/unconfigured/quota/premium states,
fa/en + RTL). Speech & listening: on-device TTS (expo-speech) for
words/examples/messages/listening scripts, recording + playback (expo-av)
with multipart upload, backend STT/TTS provider interfaces (env-configured,
honest 503 `SPEECH_NOT_CONFIGURED`), pure pronunciation scoring
(word accuracy/completeness/fluency, per-word alignment) behind
`POST /speech/assess`, listening player (segment play/pause, speed,
repeat, subtitles, comprehension questions; bundled starter scripts
labeled TTS-generated). Weakness-based recommendations
(`GET /practice/recommendations` from quiz/exam/skill/AI-feedback signals,
pure logic in shared) + speaking/writing/listening/AI entry points in the
Practice tab. Prisma: conversation scenario/difficulty/level, message
feedback Json, usage feature/durationMs, SpeechAttempt model (migration
still required).

Verified: shared 14/14, API 71/71 (mock provider/prisma), mobile 46/46,
design-tokens 3/3 tests pass; typecheck+build green for
shared/design-tokens/mobile/CMS; Expo config OK.

Waiting on credentials/environment: live AI needs `AI_BASE_URL` +
`AI_MODEL` + `AI_API_KEY` in Secure Vault/server env (rotate any key shared
in chat); server STT/TTS need `STT_*`/`TTS_*` env; Prisma
generate/validate/migration/seed + live-DB proof still blocked by the
engine-download ECONNRESET in this environment (API typecheck cascade from
ungenerated client). See docs/ai-gateway.md for the exact go-live vars.

## Phase 4 status (2026-12-29)

Implemented: Community complete — friend requests (send/accept/decline/remove),
privacy-aware user search/profiles, direct messages (REST, polling cursor;
WebSocket deferred, needs @nestjs/websockets), study groups with group chat,
group challenges + leaderboard, shared content posts with visibility levels,
report/block enforcement, admin/editor moderation queue in API + CMS page,
rate limits/anti-spam. Exam Center — builder (skill/level/topic/count/timed,
honest 422 when the question bank is too small), attempt autosave, server
scoring with explanations, weakness report + recommended practice, IELTS-style
and TOEFL-style starter mocks (12 authored questions each, labelled
starter/not official) with band/scaled-score estimation (estimates, not
official conversions). Subscriptions — plan catalog, lifecycle
trial/active/grace/cancelled_active/expired, transaction history, Apple/Google
IAP receipt validation + Stripe web checkout provider interfaces (env-configured,
honest 503 `PAYMENTS_NOT_CONFIGURED` when unconfigured, no fake receipts),
Stripe webhook HMAC verification + idempotency, Google RTDN re-verification,
restore purchases; Apple server notifications are recorded idempotently but do
not grant entitlement until JWS x5c chain verification lands (granting path is
receipt verify/restore). Offline — expo-sqlite local store, download manager,
offline flashcard/exercise completion, outbound sync queue with backoff and
dead-letter, LWW conflict resolution (version, then timestamp) with server
reconciliation endpoint, connectivity + sync-status UI. Gamification —
18 achievements with auto-awarding, weekly goals, privacy-aware leaderboard,
deterministic daily/weekly challenges with one-time XP claim. Prisma: 59
models (migration required). Shared pure logic: exam scoring, subscription
lifecycle, sync conflict, gamification, community privacy.

Verified: shared 32/32, design-tokens 3/3, API 106/106 (mock prisma/providers),
mobile 61/61 tests pass; typecheck green shared/design-tokens/mobile/CMS;
build green shared/design-tokens/CMS; Expo config OK; secret scan zero.

Payment env vars (server-only, empty = provider disabled): Apple
`APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY_ID`, `APPLE_IAP_PRIVATE_KEY`,
`APPLE_IAP_BUNDLE_ID`, `APPLE_IAP_ENVIRONMENT`,
`APPLE_IAP_PRODUCT_ID_PREMIUM`; Google `GOOGLE_PLAY_PACKAGE_NAME`,
`GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL`,
`GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY`, `GOOGLE_PLAY_PRODUCT_ID_PREMIUM`,
`GOOGLE_PLAY_RTDN_VERIFICATION_TOKEN`; Stripe `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_ID_PREMIUM_MONTHLY`,
`STRIPE_PRICE_ID_PREMIUM_YEARLY`, `STRIPE_SUCCESS_URL`, `STRIPE_CANCEL_URL`.

Still blocked/waiting: live AI/STT/TTS credentials (`AI_*`/`STT_*`/`TTS_*`),
payment provider credentials above, Prisma generate/validate/migration/seed +
live-DB proof (engine download ECONNRESET in this environment), Apple JWS x5c
verification, WebSocket realtime, device/emulator verification of native
SQLite/NetInfo.

## Phase 5 status (2026-12-29)

Implemented: content starter-v2 (A0/B2/C1/C2 starter courses; 7 courses,
42 lessons, 84 questions, 56 dictionary entries), placement test A0–C2
(shared estimation logic + server-only question bank + API), Personal
Learning Studio API + mobile (notes, decks/custom flashcards, custom quiz
builder/attempt, saved library, SRS review plan, text analysis with honest
ai_not_configured state), dashboard analytics API + Home charts,
notification preferences + local reminder scheduling + push-token interface
(delivery env-configured), observability (Sentry thin adapters with PII
scrubbing, Prometheus /metrics with real counters, health/readiness,
correlation ids, OTel bootstrap interface, Grafana dashboard + compose
monitoring profile), privacy (data export, account deletion with purge-job
design, consents/preferences, fa/en privacy/terms drafts for legal review,
data-retention doc), release readiness (eas.json, app.json metadata with
marked placeholders, generated placeholder icon/splash assets, store listing
fa/en, release checklist, CI release workflow, security headers/CORS/body
limits, accessibility labels/touch targets + WCAG contrast token tests,
dependency-audit report). Prisma: 66 models (migration required).

Verified (integration run): turbo test 6/6 tasks — shared 39/39,
design-tokens 7/7, API 163/163 (mock prisma/providers), mobile 86/86
(total 295 tests); typecheck green shared/design-tokens/mobile/CMS
(CMS @types/react pinned exact 19.0.10/19.0.4 to fix type duplication);
build green shared/design-tokens/CMS; Expo config OK. Secret scan: only a
fake key-shaped fixture in the PII-scrubbing test; no real secret in source.
API typecheck still cascades from the ungenerated Prisma client.

Remaining external steps (exact): AI_BASE_URL/AI_MODEL/AI_API_KEY in Secure
Vault/server env (rotate any chat-shared key), STT_*/TTS_* and payment
provider credentials, PUSH_PROVIDER + EAS projectId, Sentry DSNs +
METRICS_TOKEN + monitoring deployment, BullMQ worker entrypoint for purge
jobs, Prisma generate/migration/seed + live PostgreSQL/Redis environment,
legal review/hosting of privacy/terms, final bundle id + Apple/Play store
accounts + eas init + store products/sandbox billing, final brand artwork/
screenshots/privacy labels, device/emulator QA (SQLite, notifications,
a11y), pnpm audit in an environment where the registry allows it, Apple
JWS x5c verification, WebSocket realtime.

## Deployment status (2026-12-29)

Deployment package prepared (docs + infra): production Docker Compose
(`infra/docker-compose.prod.yml`, single-VPS + Caddy TLS recommended),
app Dockerfiles, `infra/scripts/{backup,restore,migrate-seed,smoke-test}.sh`,
GitHub Actions deploy workflow (`.github/workflows/deploy.yml`), initial
Prisma migration, full env contract in [env-matrix.md](env-matrix.md), and a
Persian step-by-step hosting guide in [deployment-fa.md](deployment-fa.md).
AI provider bynara/NaraRouter verified live (`AI_BASE_URL`/`AI_MODEL` known;
`AI_API_KEY` only in Secure Vault / hosting secret manager, entered by the
owner). Still external: choosing/buying hosting + domain, entering secrets
in the hosting dashboard, first production deploy + smoke test, and the
provider credentials listed under Phase 5 above.

DB proof update (2026-12-29): Prisma schema validated and client generated
(engines fetched via proxy-aware curl in this VM; normal CI/prod installs
need no workaround). Initial migration generated by Prisma (66 tables,
35 enums, 92 FKs), applied verbatim to PGlite (PostgreSQL WASM) with
constraint/FK/enum rejection checks passing, and the real seed ran twice
idempotently against it (`tools/db-proof/`). The 12 API typecheck errors
exposed by the real generated client were fixed; API typecheck is green and
API tests pass 163/163. Still not proven here: Docker image builds,
`prisma migrate deploy` against networked PostgreSQL, and Redis/BullMQ
runtime (no Docker/Postgres/Redis binaries in this VM).
