# GitHub Actions

- `ci.yml` — on every push and pull request: Node 20 + pnpm 9, install,
  then lint / typecheck / test via Turborepo, plus `prisma validate` when
  `apps/api/prisma/schema.prisma` exists (explicitly logged as skipped until
  then — no fake pass steps).
- Once `pnpm-lock.yaml` is committed, switch install to `--frozen-lockfile`
  (marked TODO in `ci.yml`) and enable dependency caching keyed on it.
- No secrets are needed by CI today. Future deploy workflows must pull
  secrets from GitHub/environment secret stores — never commit them, and
  never expose the AI provider key to client builds.
