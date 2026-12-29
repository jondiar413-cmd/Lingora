/**
 * LINGORA seed proof: boots PGlite, applies the init migration, exposes it
 * over a TCP socket (PGLiteSocketServer), then runs the real compiled seed
 * (apps/api/prisma/seed.ts via the prisma:seed tsc step) against it TWICE
 * with a real PrismaClient, and asserts row counts are identical after both
 * runs (idempotency). Exits non-zero on any failure.
 *
 * Prereqs: `prisma generate` has run in apps/api, and the seed is compiled:
 *   cd apps/api && ./node_modules/.bin/tsc prisma/seed.ts prisma/seed-data.ts \
 *     --module commonjs --target es2022 --moduleResolution node \
 *     --esModuleInterop --skipLibCheck --outDir node_modules/.cache/lingora-seed
 * Run:  cd tools/db-proof && npm install && node seed-proof.mjs
 * If Prisma cannot find its query engine (offline/proxied environments),
 * set PRISMA_QUERY_ENGINE_LIBRARY to a downloaded libquery_engine .so.node;
 * it is forwarded to the seed process.
 */
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const PORT = 55432;

const db = new PGlite();
await db.waitReady;
await db.exec(
  await readFile(
    resolve(repo, 'apps/api/prisma/migrations/20261229000000_init/migration.sql'),
    'utf8',
  ),
);
console.log('Migration applied to PGlite.');

const server = new PGLiteSocketServer({ db, host: '127.0.0.1', port: PORT });
await server.start();
console.log(`PGlite socket server on 127.0.0.1:${PORT}`);

function runSeed(label) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(
      process.execPath,
      [resolve(repo, 'apps/api/node_modules/.cache/lingora-seed/seed.js')],
      {
        cwd: resolve(repo, 'apps/api'),
        env: {
          ...process.env,
          // pgbouncer=true disables Prisma prepared statements: the PGlite
          // socket server reuses one backend session, so a second process
          // would otherwise collide on statement names (42P05). A real
          // PostgreSQL server does not need this.
          DATABASE_URL: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres?connection_limit=1&pgbouncer=true`,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      console.log(`--- seed ${label} (exit ${code}) ---\n${out.trim()}`);
      if (code === 0) resolvePromise();
      else reject(new Error(`seed ${label} exited ${code}`));
    });
  });
}

async function counts() {
  const tables = ['Role', 'Plan', 'AiTutor', 'Course', 'Chapter', 'Lesson', 'Exercise', 'VocabularyEntry', 'ContentVersion'];
  const result = {};
  for (const t of tables) {
    result[t] = Number((await db.query(`select count(*)::int as n from "${t}"`)).rows[0].n);
  }
  return result;
}

let ok = true;
try {
  await runSeed('run 1');
  const first = await counts();
  console.log('Counts after run 1:', JSON.stringify(first));
  await runSeed('run 2 (idempotency)');
  const second = await counts();
  console.log('Counts after run 2:', JSON.stringify(second));
  const identical = JSON.stringify(first) === JSON.stringify(second);
  const nonEmpty = Object.values(first).every((n) => n > 0);
  console.log(`${identical && nonEmpty ? 'PASS' : 'FAIL'}  seed idempotent and non-empty`);
  ok = identical && nonEmpty;
} catch (err) {
  console.error('FAIL ', err.message);
  ok = false;
} finally {
  await server.stop();
  await db.close();
}
process.exit(ok ? 0 : 1);
