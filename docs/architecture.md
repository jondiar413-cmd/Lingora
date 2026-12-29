# Architecture

Monorepo (pnpm workspaces + Turborepo). One backend: a **NestJS modular
monolith** — modules with clear boundaries inside one deployable, so it can be
split later along those seams without a rewrite. PostgreSQL (Prisma) is the
system of record; Redis backs cache, rate limiting, and BullMQ job queues.

```mermaid
flowchart LR
  subgraph Clients
    M[Mobile<br/>Expo Router / RN / TS<br/>5 tabs]
    C[CMS<br/>Next.js App Router]
  end
  subgraph API["apps/api — NestJS modular monolith"]
    AUTH[auth / users / RBAC]
    LEARN[courses / dictionary / progress / studio]
    AI[ai-gateway]
    SOC[community / gamification / exams]
    BILL[billing / entitlements]
    SYNC[sync / content]
    JOBS[BullMQ workers]
  end
  DB[(PostgreSQL 16<br/>Prisma)]
  R[(Redis 7<br/>cache · queues · rate limit)]
  PROV[AI provider<br/>OpenAI-compatible]
  PY[Python AI worker<br/>future extension point]
  STORE[Apple / Google IAP<br/>+ web payments]

  M -->|HTTPS /api/v1 + JWT| API
  C -->|HTTPS /api/v1 + admin JWT| API
  AUTH & LEARN & SOC & BILL & SYNC --> DB
  JOBS --> R
  API --> R
  AI -->|server env key only| PROV
  JOBS -.->|queue: speech / embeddings / scoring| PY
  BILL -.-> STORE
```

## Module boundaries (apps/api)

| Module | Owns | Must not |
|---|---|---|
| `auth`, `users` | credentials, sessions/refresh tokens, RBAC roles | leak password hashes/tokens in DTOs |
| `courses`, `content` | CEFR tree, lessons, exercises, publish state | serve draft content to learners |
| `dictionary` | entries, examples, IPA, audio refs | depend on AI provider at read time |
| `progress`, `gamification` | attempts, XP, streaks, badges, CEFR estimate | trust client-reported scores |
| `studio` | notes, flashcards/SRS, saved items | — |
| `ai-gateway` | provider adapters, quotas, usage logs, tutor prompts | expose keys/prompts to clients |
| `speech` | TTS/STT/pronunciation jobs | block request threads on long jobs (queue them) |
| `exams` | exam papers, attempts, band scoring | reveal answer keys pre-submit |
| `community` | posts, groups, reports, blocks | bypass moderation/privacy rules |
| `billing` | plans, entitlements, store receipts | grant entitlements from client claims alone |
| `sync` | offline pack manifests, change feed | accept client writes to server-authoritative entities |

Rules: modules communicate through service interfaces/events, not by reaching
into each other's tables; shared types/logic live in `packages/shared`;
design tokens in `packages/design-tokens`; config in `packages/config`.

## Data flow (typical lesson attempt)

1. Mobile fetches published course content (`GET /api/v1/courses/...`), cached
   and optionally downloaded as an offline pack.
2. Learner answers; mobile posts the attempt (or queues it offline).
3. API scores server-side, updates progress/XP/streak in one transaction,
   enqueues any follow-up jobs (SRS scheduling, notifications) on BullMQ.
4. Dashboard reads aggregated progress; entitlements gate premium content
   before it is served.

## Python AI worker extension point

Speech analysis, embeddings, and heavy scoring may outgrow Node. The seam is
the **queue**: API enqueues a typed job (BullMQ/Redis) with an object-storage
reference to audio/text; a future Python worker consumes it and writes results
back via an internal API callback / result queue. No client ever talks to the
worker directly, and the API remains the only holder of provider keys.

## Environments

Local: Docker Compose PostgreSQL + Redis (`infra/`), apps run via pnpm.
Staging/production: managed PostgreSQL/Redis, secrets from a secret manager,
API + CMS as separate deployables, mobile via EAS/store pipelines (Phase 5).
