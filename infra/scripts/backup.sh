#!/usr/bin/env bash
# LINGORA PostgreSQL backup.
#
# Default mode: pg_dump inside the production Compose postgres container
# (credentials never leave the container / .env.production).
# Alternative:  DATABASE_URL=postgresql://... infra/scripts/backup.sh
#               (requires pg_dump on this host; URL is read from the
#               environment only, never hard-coded or printed).
#
# Env: BACKUP_DIR (default <repo>/backups), BACKUP_RETENTION_DAYS (default 14),
#      COMPOSE_FILE / ENV_FILE overrides for the Compose paths.
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
COMPOSE_FILE="${COMPOSE_FILE:-$REPO_ROOT/infra/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$REPO_ROOT/infra/.env.production}"
BACKUP_DIR="${BACKUP_DIR:-$REPO_ROOT/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

mkdir -p "$BACKUP_DIR"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/lingora-$TIMESTAMP.sql.gz"
TMP="$OUT.partial"

cleanup() { rm -f "$TMP"; }
trap cleanup EXIT

if [ -n "${DATABASE_URL:-}" ]; then
  command -v pg_dump >/dev/null || { echo "ERROR: pg_dump not found on PATH (needed for DATABASE_URL mode)" >&2; exit 1; }
  echo "Backing up via DATABASE_URL -> $OUT"
  pg_dump --no-owner --no-privileges "$DATABASE_URL" | gzip -9 > "$TMP"
else
  command -v docker >/dev/null || { echo "ERROR: docker not found on PATH" >&2; exit 1; }
  [ -f "$ENV_FILE" ] || { echo "ERROR: $ENV_FILE not found (copy infra/.env.production.example and fill it in)" >&2; exit 1; }
  echo "Backing up via Compose postgres container -> $OUT"
  # POSTGRES_USER/POSTGRES_DB are read from the container's own environment.
  docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
    sh -c 'pg_dump --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
    | gzip -9 > "$TMP"
fi

# Sanity: non-empty and valid gzip before calling it a backup.
[ -s "$TMP" ] || { echo "ERROR: backup is empty" >&2; exit 1; }
gzip -t "$TMP"
mv "$TMP" "$OUT"
trap - EXIT
echo "Backup written: $OUT ($(du -h "$OUT" | cut -f1))"

# Retention: prune only our own backup files older than RETENTION_DAYS.
if [ "$RETENTION_DAYS" -gt 0 ] 2>/dev/null; then
  find "$BACKUP_DIR" -maxdepth 1 -name 'lingora-*.sql.gz' -type f \
    -mtime "+$RETENTION_DAYS" -print -delete | sed 's/^/Pruned old backup: /'
fi
