# LINGORA — Learn Beyond Limits

A professional English-learning ecosystem for Android/iOS: structured CEFR
courses, AI tutors, a smart dictionary, speech/listening practice, an exam
center, a progress dashboard, a personal studio, community, and gamification —
freemium, offline-capable, fully RTL/LTR (Persian/English first), with a
Premium Hybrid design system (Deep Navy `#0B1026`, Electric Purple `#7C3AED`,
Cyan Blue `#06B6D4`, White, Soft Gray; light / dark / system themes).

MVP scope is **A1–B1**; the roadmap extends to **A0–C2**.

## Honest status: Phase 3 built, NOT the full product

This repository is **not a finished, store-ready product**. Phases 0–3 are
implemented: monorepo + design system, auth, A1–B1 starter content,
dictionary/SRS, CMS with RBAC, and the AI/speech layer (AI Gateway with
conversations, streaming, structured feedback and quotas; on-device TTS,
speaking recording/assessment, listening player) — wired but **not live**
until provider env vars are set server-side (see docs/ai-gateway.md).
Community, exams, and subscriptions land in later phases — see
[docs/roadmap.md](docs/roadmap.md) and the status column in
[docs/product-blueprint.md](docs/product-blueprint.md). Nothing in this README
should be read as "feature complete."

Design skills: `github.com/elayadesign/ai-design-skills` (commit `456d9e0d`)
was cloned and its two skills — `landing-page-design` and `figma-designer` —
manually installed (hash-verified, no scripts executed). They are
landing-page/Figma skills, not a mobile design system; only transferable
principles were adopted, and the LINGORA spec wins on conflicts — see
[docs/design-system.md](docs/design-system.md).

## Repo map

| Path | What it is |
|---|---|
| `apps/mobile/` | Expo Router + React Native + TypeScript app (5 tabs: Home, Learn, Practice, Community, Profile) |
| `apps/api/` | NestJS modular monolith, PostgreSQL + Prisma, Redis + BullMQ, AI Gateway |
| `apps/cms/` | Next.js (App Router) admin/CMS skeleton — see [apps/cms/README.md](apps/cms/README.md) |
| `packages/shared/` | CEFR levels, plans/entitlements, tutor personas, SRS, scoring |
| `packages/design-tokens/` | Premium Hybrid tokens (single source of truth for mobile + CMS) |
| `packages/config/` | Shared TypeScript/tooling config |
| `docs/` | Product blueprint, architecture, security, AI, offline, design, roadmap |
| `infra/` | Local Docker Compose (PostgreSQL, Redis) — see [infra/README.md](infra/README.md) |
| `.github/workflows/` | CI (lint / typecheck / test via Turborepo) |

Tooling: **pnpm workspaces + Turborepo**, TypeScript throughout.

## Quickstart

Prerequisites: **Node.js 20+**, **pnpm 9**, **Docker** (with Compose).

```bash
# 1. Environment — copy the example and fill in LOCAL values only
cp .env.example .env
#    AI_API_KEY / AI_BASE_URL / AI_MODEL stay empty until a provider is
#    chosen and the key is placed in a secret manager / Secure Vault.
#    Never commit .env. Never put AI keys in the mobile app.

# 2. Local database + cache (PostgreSQL 16, Redis 7)
docker compose -f infra/docker-compose.yml up -d

# 3. Install workspace dependencies
pnpm install

# 4. Run everything in dev (Turborepo)
pnpm dev
#    …or one app, e.g. the CMS:
pnpm --filter @lingora/cms dev
```

Other root scripts: `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`.

## Security note — AI keys

- The AI provider key lives **server-side only**, injected via environment /
  secret manager / Secure Vault as `AI_API_KEY` (with `AI_BASE_URL`,
  `AI_MODEL`). It must never ship in the mobile bundle, the CMS client, git,
  or chat logs.
- **Rotate any key that was ever shared in chat** (or pasted anywhere
  non-secret) before using it — treat it as compromised.
- `.env.example` files contain empty placeholders only. See
  [docs/security-privacy.md](docs/security-privacy.md) and
  [docs/ai-gateway.md](docs/ai-gateway.md).

## Documentation

- [Product blueprint — all 20 areas mapped to modules & phases](docs/product-blueprint.md)
- [Architecture](docs/architecture.md) · [Data model](docs/data-model.md) · [API conventions](docs/api-conventions.md)
- [Security & privacy](docs/security-privacy.md) · [AI Gateway](docs/ai-gateway.md)
- [Offline & sync](docs/offline-sync.md) · [Freemium & entitlements](docs/freemium-entitlements.md)
- [CMS content lifecycle](docs/cms-content-lifecycle.md) · [Design system](docs/design-system.md)
- [Testing & quality](docs/testing-quality.md) · [Roadmap](docs/roadmap.md)
- [Observability](docs/observability.md) · [Data retention & deletion](docs/data-retention.md)
- [Privacy policy draft](docs/privacy-policy.md) · [Terms draft](docs/terms.md) (both pending legal review)
- [Store listing drafts](docs/store-listing.md) · [Release checklist](docs/release-checklist.md) · [Dependency audit](docs/dependency-audit.md)
- Deployment: [env matrix](docs/env-matrix.md) · [Persian hosting guide](docs/deployment-fa.md) (VPS + Docker Compose prod + Caddy, backups, rollback) · [Free no-card guide](docs/free-deployment-fa.md) (Render free + Neon + Upstash, `render.yaml`)
