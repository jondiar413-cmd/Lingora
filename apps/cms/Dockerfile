# LINGORA CMS — production image (Next.js standalone output).
#
# Build from the REPO ROOT (pnpm workspace context):
#   docker build -f apps/cms/Dockerfile -t lingora-cms \
#     --build-arg NEXT_PUBLIC_API_URL=https://api.example.com .
#
# NEXT_PUBLIC_API_URL is inlined into the client bundle at build time
# (public URL only — never put a secret in a NEXT_PUBLIC_* variable).

FROM node:20-bookworm-slim AS base
ENV PNPM_HOME="/pnpm" \
    PATH="/pnpm:$PATH" \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

# Dependencies: filtered to @lingora/cms + workspace root. All workspace
# manifests are copied so --frozen-lockfile sees the full importer set.
# (The CMS has no @lingora/* workspace dependencies today — verified in
# apps/cms/package.json — so shared/design-tokens are not built here.
# If the CMS starts importing them, add them to the filter and build
# them before `next build`, like apps/api/Dockerfile does.)
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/cms/package.json apps/cms/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/design-tokens/package.json packages/design-tokens/package.json
COPY packages/config/package.json packages/config/package.json
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter @lingora/cms... --filter lingora

FROM deps AS build
ARG NEXT_PUBLIC_API_URL=http://localhost:3000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL} \
    NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1
COPY apps/cms apps/cms
# next.config.mjs sets output:'standalone' + outputFileTracingRoot=<repo
# root>, so the standalone tree mirrors the monorepo layout and the entry
# point is .next/standalone/apps/cms/server.js.
RUN pnpm --filter @lingora/cms build

# Runtime: standalone server only (no pnpm, no source, no dev deps).
FROM node:20-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=3001 \
    HOSTNAME=0.0.0.0 \
    NEXT_TELEMETRY_DISABLED=1
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/cms/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/cms/.next/static ./apps/cms/.next/static
# NOTE: apps/cms has no public/ directory yet. If one is added, also copy:
#   COPY --from=build --chown=node:node /app/apps/cms/public ./apps/cms/public
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "apps/cms/server.js"]
