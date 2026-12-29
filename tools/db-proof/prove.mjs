/**
 * LINGORA live-DB proof (no Docker / no system PostgreSQL needed).
 *
 * Boots PGlite — real PostgreSQL compiled to WASM — in memory, applies the
 * checked-in initial Prisma migration SQL verbatim, then runs smoke checks:
 * table/enum/FK counts, a User -> Course -> Chapter insert chain respecting
 * foreign keys, a join select, a unique-constraint violation, and an FK
 * violation (both must be rejected). Exits non-zero on any failure.
 *
 * Run:  cd tools/db-proof && npm install && node prove.mjs
 * (Optionally pass a migration path: node prove.mjs <path-to-migration.sql>)
 */
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = dirname(fileURLToPath(import.meta.url));
const migrationPath = process.argv[2]
  ? resolve(process.argv[2])
  : resolve(here, '../../apps/api/prisma/migrations/20261229000000_init/migration.sql');

let failures = 0;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

const sql = await readFile(migrationPath, 'utf8');
console.log(`Migration: ${migrationPath} (${sql.length} bytes)`);

const db = new PGlite(); // in-memory
await db.waitReady;
const version = (await db.query('select version() as v')).rows[0].v;
console.log(`Engine: ${version}`);

// 1. Apply the migration verbatim.
await db.exec(sql);
check('migration SQL applies cleanly', true);

// 2. Schema shape.
const tables = Number(
  (await db.query(
    "select count(*)::int as n from information_schema.tables where table_schema = 'public'",
  )).rows[0].n,
);
check('66 tables created', tables === 66, `got ${tables}`);

const enums = Number(
  (await db.query(
    "select count(*)::int as n from pg_type t join pg_namespace n on n.oid = t.typnamespace where t.typtype = 'e' and n.nspname = 'public'",
  )).rows[0].n,
);
check('35 enum types created', enums === 35, `got ${enums}`);

const fks = Number(
  (await db.query(
    "select count(*)::int as n from information_schema.table_constraints where constraint_type = 'FOREIGN KEY' and constraint_schema = 'public'",
  )).rows[0].n,
);
check('foreign keys present', fks >= 90, `got ${fks}`);

// 3. Insert chain respecting FKs (ids are cuid-shaped strings, as Prisma sends;
//    updatedAt has no DB default because @updatedAt is client-managed).
await db.query(
  `insert into "User" ("id", "email", "updatedAt") values ($1, $2, now())`,
  ['proof_user_1', 'proof@lingora.example'],
);
await db.query(
  `insert into "Course" ("id", "slug", "title", "level", "status", "authorId", "updatedAt")
   values ($1, $2, $3, 'A1', 'published', $4, now())`,
  ['proof_course_1', 'proof-a1', 'Proof Course A1', 'proof_user_1'],
);
await db.query(
  `insert into "Chapter" ("id", "courseId", "title", "updatedAt") values ($1, $2, $3, now())`,
  ['proof_chapter_1', 'proof_course_1', 'Chapter 1'],
);
check('insert User + Course(author FK) + Chapter(course FK)', true);

// 4. Join select returns the chain with enum/default values intact.
const joined = (
  await db.query(
    `select u."email" as email, u."status" as user_status, c."slug" as slug,
            c."level" as level, c."status" as course_status, ch."title" as chapter
       from "Chapter" ch
       join "Course" c on c."id" = ch."courseId"
       join "User" u on u."id" = c."authorId"
      where ch."id" = $1`,
    ['proof_chapter_1'],
  )
).rows[0];
check(
  'join select User/Course/Chapter',
  joined?.email === 'proof@lingora.example' &&
    joined?.user_status === 'active' &&
    joined?.slug === 'proof-a1' &&
    joined?.level === 'A1' &&
    joined?.course_status === 'published' &&
    joined?.chapter === 'Chapter 1',
  JSON.stringify(joined),
);

// 5. Unique constraint is enforced (Course.slug).
let uniqueRejected = false;
try {
  await db.query(
    `insert into "Course" ("id", "slug", "title", "level", "updatedAt")
     values ('proof_course_dup', 'proof-a1', 'Duplicate', 'A1', now())`,
  );
} catch {
  uniqueRejected = true;
}
check('duplicate Course.slug rejected (unique)', uniqueRejected);

// 6. Foreign key is enforced (Chapter.courseId -> Course.id).
let fkRejected = false;
try {
  await db.query(
    `insert into "Chapter" ("id", "courseId", "title", "updatedAt")
     values ('proof_chapter_bad', 'no_such_course', 'Orphan', now())`,
  );
} catch {
  fkRejected = true;
}
check('orphan Chapter.courseId rejected (FK)', fkRejected);

// 7. Enum domain is enforced (Course.level must be a CefrLevel).
let enumRejected = false;
try {
  await db.query(
    `insert into "Course" ("id", "slug", "title", "level", "updatedAt")
     values ('proof_course_bad', 'proof-bad', 'Bad level', 'Z9', now())`,
  );
} catch {
  enumRejected = true;
}
check('invalid CefrLevel rejected (enum)', enumRejected);

await db.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
