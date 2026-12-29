# Dependency audit report

Date: 2026-12-29 (workspace clock). Tooling: pnpm 9.15.0.

## Vulnerability audit — BLOCKED in this environment (honest result)

`pnpm audit --json` could not run here: the package-registry policy proxy
rejected the audit endpoint:

```
ERR_PNPM_AUDIT_BAD_RESPONSE
POST /-/npm/v1/security/audits not permitted by policy (403, policy_denied)
```

So **no vulnerability verdict exists yet** — this report must not be read as
"no known vulnerabilities". Required external step: run
`pnpm audit --audit-level=high` in CI (already wired into
`.github/workflows/release.yml` verify job) or any environment with normal
registry access, triage findings, and record the outcome here before release.

## Outdated snapshot (what could be checked)

`pnpm outdated -r` succeeded. The stack is pinned to coherent, older major
lines; several are multiple majors behind the registry's latest. That is a
maintenance/security-debt signal (older lines eventually stop receiving
patches), not an instruction to blindly upgrade before a release:

| Area | Pinned | Registry latest (snapshot) | Note |
|---|---|---|---|
| NestJS (`@nestjs/*`) | 10.4.x | 12.x | Two majors behind; plan a dedicated upgrade with full API test pass. |
| Prisma (`prisma`, `@prisma/client`) | 5.22 | 7.x | Also: client generation currently fails in this environment (engine download), so typecheck is blocked until `prisma generate` succeeds somewhere. |
| Expo SDK | 52 | 58 | Mobile majors move fast; upgrade via `expo upgrade` per-SDK, retest native modules (av, sqlite, secure-store). |
| React Native | 0.76 | (via Expo) | Tied to Expo SDK. |
| Next.js (CMS) | 15 | — | Within supported line at pin time; verify at release. |
| BullMQ | 5.x | 6.x | Worker entrypoint still TODO; upgrade with that work. |
| eslint / typescript-eslint | 8 / 7 | 10 / 8 | Dev-only; flat-config migration. |
| turbo | 2.3.7 | 2.11.x | Patch/minor line; low-risk bump. |

Exact per-package output was captured during the audit run; re-run
`pnpm outdated -r` for the current list rather than trusting this snapshot.

## Recommendations

1. CI gate: `pnpm audit --audit-level=high` on every release (done in
   release.yml) and ideally weekly scheduled audit + Dependabot/Renovate.
2. Schedule framework majors (Nest 10→current, Prisma 5→current, Expo
   52→current) as separate, tested changes — never bundled into a store
   submission.
3. Keep the dependency surface thin: observability was implemented without
   new SDK dependencies (Sentry/OTel/Prometheus adapters) partly for this
   reason; revisit when the SDK features are actually needed.
4. Lockfile: install with `--frozen-lockfile` in CI/release (release.yml
   does; ci.yml still uses `--no-frozen-lockfile` with a TODO).
