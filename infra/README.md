# Infrastructure (local development)

```bash
# PostgreSQL 16 + Redis 7 only (the normal local setup)
docker compose -f infra/docker-compose.yml up -d

# Check health / logs / stop
docker compose -f infra/docker-compose.yml ps
docker compose -f infra/docker-compose.yml logs -f postgres redis
docker compose -f infra/docker-compose.yml down        # keep data volumes
docker compose -f infra/docker-compose.yml down -v     # DELETE local data
```

| Service | Image | Local port | Notes |
|---|---|---|---|
| `postgres` | `postgres:16` | 5432 | volume `postgres-data`, `pg_isready` healthcheck |
| `redis` | `redis:7` | 6379 | AOF persistence, volume `redis-data`, ping healthcheck |
| `api` | build `apps/api/Dockerfile` | 3000 | **profile-gated placeholder** (`--profile apps`) until the Dockerfile exists |
| `cms` | build `apps/cms/Dockerfile` | 3001 | **profile-gated placeholder** (`--profile apps`) |

Connection strings for local apps (matching the compose defaults):

```bash
DATABASE_URL=postgresql://lingora:lingora_local_dev_only@localhost:5432/lingora
REDIS_URL=redis://localhost:6379
```

**Local-dev-only credentials.** The defaults in `docker-compose.yml` exist so
a fresh clone runs with zero setup. Override them via `infra/.env` if you
like, and never reuse them outside your machine. Staging/production use
managed PostgreSQL/Redis with secrets from a secret manager / Secure Vault;
AI provider keys (`AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL`) are empty
placeholders here and must only ever be injected server-side.

## Monitoring profile (Prometheus + Grafana)

```bash
docker compose -f infra/docker-compose.yml --profile apps --profile monitoring up -d
# Prometheus http://localhost:9090 · Grafana http://localhost:3002 (admin / local-dev password, override via GRAFANA_ADMIN_PASSWORD)
```

Prometheus scrapes the API's `GET /api/v1/metrics`; the "LINGORA API —
Overview" dashboard is auto-provisioned from `infra/monitoring/`.
See [docs/observability.md](../docs/observability.md) for metric meanings,
honest limits, and production scrape-token setup.
