# LINGORA API — production image (also runs the BullMQ worker:
# `node dist/worker.js`, see infra/docker-compose.prod.yml).
#
# Build from the REPO ROOT (pnpm workspace context):
#   docker build -f apps/api/Dockerfile -t lingora-api .
#
# No secrets are baked in: every credential arrives at runtime via the
# hosting secret manager / infra/.env.production (never commit that file).

# ---------------------------------------------------------------------------
# Base: Node 20 (engines: >=20) on Debian slim — glibc, so argon2 prebuilds
# and Prisma engines work without a musl rebuild.
# ---------------------------------------------------------------------------
FROM node:20-bookworm-slim AS base
ENV PNPM_HOME="/pnpm" \
    PATH="/pnpm:$PATH" \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

# ---------------------------------------------------------------------------
# Dependencies: workspace-aware, filtered to @lingora/api + its workspace
# deps (@lingora/shared) + the workspace root (root pins typescript, which
# packages/config/build-dual.mjs resolves from the root). All workspace
# manifests are copied so --frozen-lockfile sees the full importer set.
# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/cms/package.json apps/cms/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/design-tokens/package.json packages/design-tokens/package.json
COPY packages/config/package.json packages/config/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @lingora/api... --filter lingora

# ---------------------------------------------------------------------------
# Build: shared/design-tokens first (api imports @lingora/shared), then
# prisma generate, then nest build (compiles src/main.ts AND src/worker.ts
# to dist/main.js / dist/worker.js).
# ---------------------------------------------------------------------------
FROM deps AS build
# openssl: Prisma engine requirement. python3/make/g++: argon2 native build
# fallback if no prebuild matches this platform (build stage only).
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY packages/config packages/config
COPY packages/shared packages/shared
COPY packages/design-tokens packages/design-tokens
COPY apps/api apps/api
RUN pnpm --filter @lingora/shared build \
 && pnpm --filter @lingora/design-tokens build
# prisma generate only reads the schema; the placeholder DATABASE_URL is a
# syntactically valid dummy so env() resolution succeeds. It is NOT a real
# credential and the runtime value comes from the secret manager.
RUN cd apps/api \
 && DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
 DIRECT_URL=postgresql://lingora:lingora@localhost:5432/lingora \
    ./node_modules/.bin/prisma generate --schema prisma/schema.prisma
RUN pnpm --filter @lingora/api build

# ---------------------------------------------------------------------------
# Runtime: non-root, production env, tini as PID 1 (signal forwarding +
# zombie reaping; the worker/API handle SIGTERM gracefully).
#
# The whole built workspace tree is copied (filtered install only: api +
# shared/design-tokens + root tooling). Dev dependencies are intentionally
# retained for now: `prisma migrate deploy` and the seed script (which
# compiles prisma/seed.ts with tsc) run from this image via
# infra/scripts/migrate-seed.sh. Trade-off: a larger image. Future
# optimisation: `pnpm deploy --prod` into a slim runtime plus a separate
# one-off migrate image.
# ---------------------------------------------------------------------------
FROM base AS runtime
ENV NODE_ENV=production \
    PORT=3000
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app /app
USER node
WORKDIR /app/apps/api
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
# NODE_OPTIONS (e.g. --max-old-space-size=384 on Render free 512MB) is
# honoured by node automatically from the environment.
CMD ["node", "dist/main.js"]
