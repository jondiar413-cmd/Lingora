# db-proof — local live-DB proof (no Docker, no system PostgreSQL)

Proves the checked-in Prisma schema/migration/seed against a real PostgreSQL
engine using [PGlite](https://pglite.dev) (PostgreSQL compiled to WASM,
in-memory). This is a local proof harness only — production still uses a
real PostgreSQL server via `DATABASE_URL` and `prisma migrate deploy`.
It is intentionally **not** part of the pnpm workspace; it has its own
`package.json` and its `node_modules/` is gitignored.

## Run

```bash
cd tools/db-proof
npm install
node prove.mjs        # migration + smoke checks
node seed-proof.mjs   # real seed, twice (idempotency)
```

`prove.mjs` applies
`apps/api/prisma/migrations/20261229000000_init/migration.sql` verbatim and
asserts: 66 tables, 35 enum types, 92 foreign keys, a
User → Course → Chapter insert chain, a join select, and that duplicate
unique values, orphan FKs, and invalid enum values are rejected.

`seed-proof.mjs` additionally exposes PGlite over a TCP socket
(`@electric-sql/pglite-socket`, 127.0.0.1:55432) and runs the real compiled
seed with a real `PrismaClient` twice, asserting identical row counts
(Role 4, Plan 2, AiTutor 9, Course 7, Chapter 14, Lesson 42, Exercise 42,
VocabularyEntry 56, ContentVersion 1). Prerequisites: `prisma generate` has
run in `apps/api`, and the seed is compiled (the `tsc` half of the
`prisma:seed` script):

```bash
cd apps/api
./node_modules/.bin/tsc prisma/seed.ts prisma/seed-data.ts --module commonjs \
  --target es2022 --moduleResolution node --esModuleInterop --skipLibCheck \
  --outDir node_modules/.cache/lingora-seed
```

## Notes / gotchas

- The socket server reuses one backend session, so `seed-proof.mjs` passes
  `pgbouncer=true` in its throwaway `DATABASE_URL` to disable Prisma prepared
  statements (otherwise the second seed process collides on statement names,
  Postgres error 42P05). A real PostgreSQL server does not need this.
- In proxied/offline environments Prisma's own engine downloader may fail
  (it does not honor `HTTPS_PROXY`). Download the engine binaries for the
  pinned Prisma version with a proxy-aware tool (e.g. `curl`) from
  `https://binaries.prisma.sh/all_commits/<engines-hash>/<platform>/…`
  (`libquery_engine.so.node.gz`, `schema-engine.gz`, `prisma-fmt.gz`,
  `query-engine.gz`), gunzip them, and point Prisma at them:
  `PRISMA_QUERY_ENGINE_LIBRARY`, `PRISMA_SCHEMA_ENGINE_BINARY`,
  `PRISMA_FMT_BINARY`, `PRISMA_QUERY_ENGINE_BINARY`, plus
  `CHECKPOINT_DISABLE=1`. `seed-proof.mjs` forwards
  `PRISMA_QUERY_ENGINE_LIBRARY` to the seed process. Normal CI/production
  installs download engines automatically and need none of this.
- Verified 2026-12-29: `prove.mjs` 9/9 PASS, `seed-proof.mjs` PASS
  (seed run twice, counts identical), PostgreSQL 19.0 (PGlite 0.6.4).
