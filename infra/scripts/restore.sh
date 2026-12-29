#!/usr/bin/env bash
# LINGORA PostgreSQL restore — DESTRUCTIVE: overwrites the current database
# contents with the given backup (infra/scripts/backup.sh output).
#
#   infra/scripts/restore.sh backups/lingora-20260101T000000Z.sql.gz
#
# Guards: requires typing RESTORE at the prompt (or RESTORE_CONFIRM=yes for
# scripted use). In Compose mode the api/worker are stopped during the
# restore and started again afterwards. Take a fresh backup first.
#
# Alternative target: DATABASE_URL=postgresql://... (requires psql on host).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-$REPO_ROOT/infra/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$REPO_ROOT/infra/.env.production}"

BACKUP_FILE="${1:-}"
if [ -z "$BACKUP_FILE" ] || [ ! -f "$BACKUP_FILE" ]; then
  echo "Usage: $0 <backup.sql.gz>" >&2
  exit 1
fi
gzip -t "$BACKUP_FILE" || { echo "ERROR: $BACKUP_FILE is not valid gzip" >&2; exit 1; }

echo "WARNING: this will OVERWRITE the current LINGORA database with:"
echo "  $BACKUP_FILE"
if [ "${RESTORE_CONFIRM:-}" != "yes" ]; then
  printf 'Type RESTORE to continue: '
  read -r answer
  [ "$answer" = "RESTORE" ] || { echo "Aborted."; exit 1; }
fi

if [ -n "${DATABASE_URL:-}" ]; then
  command -v psql >/dev/null || { echo "ERROR: psql not found on PATH (needed for DATABASE_URL mode)" >&2; exit 1; }
  echo "Restoring via DATABASE_URL..."
  gunzip -c "$BACKUP_FILE" | psql --set ON_ERROR_STOP=1 "$DATABASE_URL"
else
  command -v docker >/dev/null || { echo "ERROR: docker not found on PATH" >&2; exit 1; }
  [ -f "$ENV_FILE" ] || { echo "ERROR: $ENV_FILE not found" >&2; exit 1; }
  compose() { docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"; }

  echo "Stopping api/worker..."
  compose stop api worker
  # Restart app services even if the restore fails, so the stack is not
  # left half-down without a clear signal.
  trap 'echo "Starting api/worker..."; compose start api worker || true' EXIT

  echo "Restoring into Compose postgres container..."
  gunzip -c "$BACKUP_FILE" | compose exec -T postgres \
    sh -c 'psql --set ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
fi

echo "Restore complete. Verify with infra/scripts/smoke-test.sh."
