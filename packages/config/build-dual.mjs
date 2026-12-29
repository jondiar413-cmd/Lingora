// Dual CJS/ESM build for @lingora library packages, using only tsc (no bundler).
//
// Run from a package directory (pnpm sets cwd to the package):
//   node ../config/build-dual.mjs
//
// Produces, from src/:
//   dist/cjs/*.js    CommonJS  (NestJS `require`, Metro via main/react-native)
//   dist/esm/*.js    ESM       (Node/bundler `import`)
//   dist/types/*.d.ts          (emitted by the CJS pass; identical for both)
//
// The package.json files written into dist/cjs and dist/esm pin the module
// format of each tree, so the root package.json needs no "type" field and
// neither tree can be misinterpreted by Node. Source files must import each
// other with explicit ".js" extensions (e.g. `from './cefr.js'`): TypeScript
// maps that to the .ts source, CJS require finds the emitted .js, and Node
// ESM — which requires an extension — is satisfied too. Extensionless or
// ".ts" specifiers break one of those three consumers.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const packageDir = process.cwd();
const require = createRequire(path.join(packageDir, 'package.json'));

function resolveTsc() {
  // Prefer a typescript install resolvable from the package, then the
  // workspace root (where this monorepo pins typescript), then PATH.
  try {
    return require.resolve('typescript/bin/tsc');
  } catch {
    const rootTsc = path.resolve(packageDir, '../../node_modules/typescript/bin/tsc');
    if (existsSync(rootTsc)) return rootTsc;
  }
  return null;
}

const tsc = resolveTsc();
const distDir = path.join(packageDir, 'dist');

rmSync(distDir, { recursive: true, force: true });

for (const config of ['tsconfig.cjs.json', 'tsconfig.esm.json']) {
  const configPath = path.join(packageDir, config);
  if (!existsSync(configPath)) {
    throw new Error(`build-dual: missing ${config} in ${packageDir}`);
  }
  if (tsc) {
    execFileSync(process.execPath, [tsc, '-p', configPath], { stdio: 'inherit', cwd: packageDir });
  } else {
    execFileSync('tsc', ['-p', configPath], { stdio: 'inherit', cwd: packageDir });
  }
}

for (const [dir, type] of [['cjs', 'commonjs'], ['esm', 'module']]) {
  const outDir = path.join(distDir, dir);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'package.json'), `${JSON.stringify({ type }, null, 2)}\n`);
}

for (const entry of ['cjs/index.js', 'esm/index.js', 'types/index.d.ts']) {
  if (!existsSync(path.join(distDir, entry))) {
    throw new Error(`build-dual: expected dist/${entry} after build in ${packageDir}`);
  }
}

console.log(`build-dual: ${path.basename(packageDir)} -> dist/{cjs,esm,types}`);
