#!/usr/bin/env bash
# LINGORA database migration + seed, run as a one-off container from the
# production API image (which contains the Prisma CLI, schema, migrations,
# and seed script).
#
#   infra/scripts/migrate-seed.sh           # migrate deploy + seed
#   SEED=false infra/scripts/migrate-seed.sh  # migrate only
#
# Run this after `docker compose ... up -d` on first deploy and after every
# release that adds migrations. `prisma migrate deploy` only applies
# committed migrations in apps/api/prisma/migrations — if that directory is
# empty/missing it fails loudly instead of inventing a schema.
# The seed is idempotent (upserts by natural key).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-$REPO_ROOT/infra/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$REPO_ROOT/infra/.env.production}"

command -v docker >/dev/null || { echo "ERROR: docker not found on PATH" >&2; exit 1; }
[ -f "$ENV_FILE" ] || { echo "ERROR: $ENV_FILE not found (copy infra/.env.production.example and fill it in)" >&2; exit 1; }

compose() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }

echo "Applying migrations (prisma migrate deploy)..."
compose run --rm api sh -c \
  'cd /app/apps/api && ./node_modules/.bin/prisma migrate deploy --schema prisma/schema.prisma'

if [ "${SEED:-true}" = "true" ]; then
  echo "Seeding starter content (idempotent)..."
  compose run --rm api sh -c \
    'cd /app && corepack pnpm --filter @lingora/api prisma:seed'
else
  echo "SEED=false — skipping seed."
fi

echo "Migrate/seed complete."
