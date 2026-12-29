# @lingora/api — LINGORA backend

NestJS 10 + TypeScript modular monolith. PostgreSQL via Prisma, Redis/BullMQ
for background jobs, Zod validation, Argon2id passwords, JWT access + rotating
refresh tokens, and a provider-agnostic AI Gateway. One deployable; modules
have hard boundaries and talk through exported services.

Base URL: `/api/v1` · OpenAPI/Swagger UI: `/api/docs`
Success envelope `{ data }`, error envelope `{ error: { code, message, details? } }`.

## Run

Prerequisites: Node >= 20, pnpm 9, PostgreSQL, (optional) Redis.

```bash
# from the monorepo root
pnpm install
cp apps/api/.env.example apps/api/.env   # fill in; secrets stay out of git
pnpm --filter @lingora/api prisma:generate
pnpm --filter @lingora/api prisma:migrate   # creates tables from prisma/schema.prisma
pnpm --filter @lingora/api start:dev
```

Scripts: `build`, `start`, `start:dev`, `typecheck`, `lint`, `test`,
`prisma:generate|migrate|deploy|studio|validate|seed`.

Seed: `prisma/seed.ts` + `prisma/seed-data.ts` (`starter-v1`) — idempotent
upserts of roles/plans/tutors plus a STARTER content set (A1/A2/B1, one
course each, 2 chapters, 6 lessons covering grammar/vocabulary/reading/
listening/writing/speaking, exercises, 24 dictionary entries with Persian
glosses). It is explicitly not a full curriculum.

> **Known integration blocker:** `@lingora/shared` currently publishes raw
> ESM TypeScript (`main: src/index.ts`, `.ts` import specifiers) while this
> API compiles to CommonJS. Before first boot, shared needs a build step
> emitting CJS (or dual ESM/CJS) with `main`/`types` pointing at `dist/`,
> or the API must run via a TS ESM loader. Imports in this app already use
> the final `@lingora/shared` specifier, so no API code changes are needed.

## Environment

See `.env.example` — every secret value there is intentionally empty.
Required: `DATABASE_URL`, `JWT_ACCESS_SECRET` (>= 32 chars),
`JWT_REFRESH_SECRET` (>= 32 chars, different from access). Optional:
`REDIS_URL` (queues/rate-limit store), `PORT` (3000), `CORS_ORIGINS`.
AI: `AI_PROVIDER=openai-compatible`, `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`
— server-side only; if any of the three is missing the API still boots and
`POST /ai/chat` returns `503 AI_NOT_CONFIGURED`. No key is ever hard-coded,
logged, or sent to clients. Env is Zod-validated and fails fast at boot
(`src/common/config/env.ts`).

## Module map

| Module | Routes (under `/api/v1`) | Notes |
|---|---|---|
| auth | `POST auth/register|login|refresh|logout|logout-all`, `GET auth/sessions|devices`, `DELETE auth/devices/:id/sessions`, `POST auth/verify-email/request|confirm`, `POST auth/password-reset/request|confirm`, `GET auth/oauth/:provider/status`, `POST auth/oauth/:provider`, `POST auth/otp/request|verify` | Argon2id, JWT rotation + reuse detection, hashed single-use email/reset tokens, Google/Apple ID-token verification (503 when unconfigured), hashed phone OTP with attempt lock + rate limits |
| users | `GET/PATCH/DELETE users/me` | Profile, soft-delete |
| learning | `GET learning/levels|courses|courses/:slug|lessons/:id|next|progress`, `POST learning/lessons/:id/complete` | Published content only; XP on first completion only; next-lesson recommendation from level/progress/weak skills |
| dictionary | `GET dictionary/search|saved|:id`, `POST/DELETE dictionary/:id/save` | Published entries only; save creates/refreshes SRS flashcard (due now), unsave archives it |
| practice | `GET practice/exercises/:id`, `POST practice/quiz/submit`, flashcards + `POST practice/flashcards/:id/review` | Shared `scoreQuiz` + `scheduleSrs` (SM-2) |
| exams | `GET exams`, `GET exams/templates`, `POST exams/templates/:slug/start`, `POST exams/build`, `POST exams/:id/start`, `PATCH exams/attempts/:id/answers` (autosave), `POST exams/attempts/:id/submit`, `GET exams/attempts/:id/report`, `GET exams/attempts` | Builder assembles private exams from the question bank (422 if insufficient); IELTS/TOEFL-style starter mocks are original, labelled `starter`, band/scaled scores are estimates; placement writes `PlacementResult` + profile level |
| progress | `GET progress/dashboard?today=`, `POST progress/activity`, `GET progress/achievements?today=`, `GET/PUT progress/weekly-goal`, `GET progress/leaderboard?today=&period=&scope=`, `GET progress/challenges?today=`, `POST progress/challenges/:id/claim` | Achievements auto-awarded on activity; leaderboard respects `progressSharing` + blocks; challenge rewards claim once |
| ai-gateway | `GET ai/tutors`, `GET ai/conversations`, `POST ai/chat` | See below |
| community | friends (+requests/remove), `users/search`, `users/:id` profile, DMs (`conversations...`, REST polling with `?after=`), groups (+leave), group messages/challenges/leaderboard, shared `posts`, reports, blocks, `moderation/reports` (editor/admin) | Privacy (`visibility`/`progressSharing`/`messagingPolicy` on profile) + block enforcement on search/profile/DM/friend/feed paths; no WebSocket gateway yet |
| subscriptions | `GET subscriptions/plans|me|transactions`, `POST subscriptions/verify|restore|checkout|cancel`, `POST subscriptions/webhooks/stripe|apple|google` | Lifecycle trial/active/grace/cancelled/expired; providers env-configured, 503 `PAYMENTS_NOT_CONFIGURED` when unset; webhook idempotency via `WebhookEvent` |
| cms | `cms/courses`, `cms/lessons` (+ `PATCH /:id`, `/status`), `GET/POST/PATCH cms/vocabulary` (+ `PATCH /:id/status`) | RBAC: `viewer` read-only, `editor`/`admin` mutate; draft/publish, version snapshots + audit log |
| notifications | `GET notifications`, `POST notifications/read-all|:id/read` | Push via BullMQ queue |
| media | `GET media/mine`, `POST media/uploads`, `POST media/uploads/:id/complete` | Interface-only upload (see below) |
| sync | `POST sync/push`, `GET sync/pull?since=&entityType=`, `POST sync/reconcile` | Per-entity results; LWW on clientVersion/clientUpdatedAt via shared `resolveConflict`; tombstone deletes |

Shared logic imported from `@lingora/shared`: `CEFR_LEVELS`, `TUTORS`
(public persona metadata only), `scoreQuiz`, `scheduleSrs`,
`calculateStreak`, `PLANS`, `hasEntitlement`, `withinQuota`.

## AI Gateway

`src/modules/ai-gateway/` — callers depend only on the `AiProvider`
interface (`chat(messages, options)`). `OpenAiCompatibleAdapter` POSTs to
`${AI_BASE_URL}/chat/completions` with `Authorization: Bearer $AI_API_KEY`
and `model: $AI_MODEL`, all from server env at call time; missing env throws
`AiNotConfiguredError` (no fake replies). Tutor **system prompts are defined
server-side only** in `tutor-prompts.ts` (id -> prompt); `@lingora/shared`
ships in the client bundle and must never contain prompts or keys.
`GET /ai/tutors` returns id/name/focus/minLevel/premium only. Quota:
`withinQuota(plan, 'aiMessagesPerDay', usedToday)` with one `AiUsage` row
recorded per provider call; premium tutors require the premium plan.
Adding Anthropic/Gemini/a local model = one new adapter + one factory case
in `ai-gateway.module.ts` (documented in `ai-provider.interface.ts`).

## Security design

- Argon2id password hashing; identical login error for unknown email / bad
  password (no enumeration).
- Access JWT 15 min; refresh JWT 30 d, different secret, only its SHA-256
  hash stored; rotation on every refresh; reuse of a revoked token revokes
  the whole session family. Logout / logout-all / per-device revocation.
- RBAC via `@Roles()` + `RolesGuard` (CMS); ownership checks on every
  user-scoped query; correct quiz answers never serialised before submit.
- Helmet, CORS allow-list from env, global + stricter auth/AI rate limits
  (`@nestjs/throttler`; in-memory store — move to Redis before scaling out),
  Zod validation stripping unknown keys, error envelope without stack leaks,
  pino structured logs with auth/password redaction.
- Secrets only from server env / secret manager. `.env` is git-ignored;
  `.env.example` values are empty.

## Implemented vs interface-only

Implemented (real DB-backed logic): auth + rotation, sessions/devices list,
email verification + password reset (hashed single-use tokens), Google/Apple
OAuth ID-token verification, phone OTP (hashed, attempt-locked, rate-limited),
users/profile, learning reads + lesson completion/progress/next-lesson
recommendation, dictionary + saved words with SRS flashcard creation, quiz
scoring, SRS flashcards, exams + placement, progress/streaks, AI chat + quota
+ usage, community basics, entitlement checks, CMS course/lesson/vocabulary
CRUD + draft/publish + snapshots + audit log (viewer read-only), notifications
inbox, sync push/pull ledger, idempotent starter seed.

Interface-only / TODO (honest, not faked): media presigned uploads (needs
object-storage account; `uploadUrl` is `null` until then), push delivery
worker (FCM/APNs), BullMQ worker entrypoint, store receipt validation /
Stripe webhooks for subscriptions (no checkout endpoint), real mail/SMS
transport (provider interfaces exist; default `dev-logger` only logs
server-side outside production and reports `delivered: false` — configure a
real provider + transport to actually send; endpoints always return a
generic `{ accepted: true }`), OAuth providers without a client-id env
return `503 OAUTH_NOT_CONFIGURED`, CMS chapter/exercise/question CRUD, sync
per-entity appliers into domain tables, achievement evaluation worker, AI
cost table (`costUsd` stays 0; tokens are recorded), Redis-backed throttler
store + access-token denylist.

## Phase 4 notes

- **Migration required:** `prisma/schema.prisma` gained profile privacy
  fields, `DirectMessage`, `GroupChallenge(+Participant)`,
  `SharedContentPost`, `ModerationAction`, `ExamSection`, `ExamQuestion`,
  exam attempt autosave/report fields, subscription provider/trial/grace
  fields, `WebhookEvent`, sync client versions, `WeeklyGoal` and
  `PeriodChallenge`. Run `prisma migrate dev` (then `prisma generate`)
  before deploying; in this sandbox Prisma engine downloads fail with
  ECONNRESET, so generate/validate/live-DB were not run — schema + code +
  mock-Prisma tests only.
- **Shared logic:** Phase 4 pure logic (exam scoring, subscription
  lifecycle, sync conflicts, gamification, community privacy) is consumed
  through `src/common/shared-phase4.ts`, which declares the expected
  `@lingora/shared` signatures, calls the shared implementation when
  present, and falls back to a small local implementation until the shared
  build lands. Delete the fallbacks once shared ships.
- **Payments env (all server-only, empty = provider disabled with 503):**
  Apple: `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY_ID`, `APPLE_IAP_PRIVATE_KEY`,
  `APPLE_IAP_BUNDLE_ID`, `APPLE_IAP_ENVIRONMENT`,
  `APPLE_IAP_PRODUCT_ID_PREMIUM`. Google: `GOOGLE_PLAY_PACKAGE_NAME`,
  `GOOGLE_PLAY_SERVICE_ACCOUNT_EMAIL`,
  `GOOGLE_PLAY_SERVICE_ACCOUNT_PRIVATE_KEY`,
  `GOOGLE_PLAY_PRODUCT_ID_PREMIUM`, `GOOGLE_PLAY_RTDN_VERIFICATION_TOKEN`.
  Stripe: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
  `STRIPE_PRICE_ID_PREMIUM_MONTHLY`, `STRIPE_PRICE_ID_PREMIUM_YEARLY`,
  `STRIPE_SUCCESS_URL`, `STRIPE_CANCEL_URL`.
  Stripe webhook signatures are verified (HMAC + tolerance, raw body);
  Google RTDN requires the verification token and re-verifies the purchase
  token against the Play API before applying; Apple Server Notifications
  are recorded idempotently but do not grant entitlement until JWS x5c
  chain verification against Apple's root CA is implemented — entitlement
  comes from App Store Server API receipt verification (`verify`/`restore`).
  No fake receipts or charges are ever produced.
