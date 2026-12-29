# Testing & Quality

## Strategy by layer

| Layer | Tooling (planned/standard) | What it covers |
|---|---|---|
| Unit | Vitest/Jest per package | shared logic (SRS, scoring, entitlements, CEFR), DTOs, services with mocked deps |
| Integration | API tests vs test PostgreSQL/Redis (Docker) | auth flows, entitlement/quota enforcement, sync push/pull, billing webhooks |
| Contract | OpenAPI snapshot | breaking API changes fail CI |
| E2E (mobile) | Maestro/Detox (Phase 2+) | onboarding, lesson completion, offline queue, paywall |
| E2E (CMS) | Playwright (Phase 2+) | draft → review → publish, RBAC denials |

`packages/shared` already has a test entry (`test/shared.test.mjs`); every new
package adds its own `test` script so `pnpm test` (Turborepo) covers it.

## CI gates (`.github/workflows/ci.yml`)

On push and pull request: install → lint → typecheck → test (via Turborepo),
plus `prisma validate` when the API schema exists. A red gate blocks merge.
No fake/placeholder pass steps: a step either runs the real check or is
explicitly conditional with a clear log line (e.g. schema not present yet).

## Definition of done

- [ ] Works in light + dark, RTL (fa) + LTR (en)
- [ ] Loading / empty / error / success / offline states implemented
- [ ] Server-side authorization + entitlement checks (not UI-only)
- [ ] No secrets in code, logs, or client bundles; env placeholders only
- [ ] Tests added for new logic; lint/typecheck/test green in CI
- [ ] Docs updated (blueprint status, API/OpenAPI, this file if process changes)
- [ ] No fake/demo data presented as real; seed data labeled as seed
- [ ] Accessibility: labels, contrast, 44pt targets, reduced motion
