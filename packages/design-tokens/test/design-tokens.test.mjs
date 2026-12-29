// Tests run against the built dist (the test script builds first), so they
// validate the exact CJS/ESM artifacts consumers load — not the TS sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as esm from '../dist/esm/index.js';
import {
  palette, spacing, radius, typography, motion,
  lightTheme, darkTheme, themeForMode,
} from '../dist/esm/index.js';

const require = createRequire(import.meta.url);
const cjs = require('../dist/cjs/index.js');

test('dual build: CJS require and ESM import expose the same API', () => {
  assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort());
  assert.equal(cjs.palette.electricPurple, palette.electricPurple);
  assert.equal(cjs.themeForMode('dark'), cjs.darkTheme);
});

test('Premium Hybrid palette + scales', () => {
  assert.equal(palette.deepNavy, '#0B1026');
  assert.equal(palette.electricPurple, '#7C3AED');
  assert.equal(palette.cyanBlue, '#06B6D4');
  const spacingValues = Object.values(spacing);
  assert.deepEqual(spacingValues, [...spacingValues].sort((a, b) => a - b));
  assert.ok(radius.pill > radius.lg);
  assert.equal(typography.sizes.body, 16);
  assert.ok(motion.fast < motion.normal && motion.normal < motion.slow);
});

test('themes bind to palette and resolve by mode', () => {
  assert.equal(lightTheme.mode, 'light');
  assert.equal(lightTheme.primary, palette.electricPurple);
  assert.equal(darkTheme.mode, 'dark');
  assert.equal(darkTheme.background, palette.deepNavy);
  assert.equal(themeForMode('light', true), lightTheme);
  assert.equal(themeForMode('dark', false), darkTheme);
  assert.equal(themeForMode('system', true), darkTheme);
  assert.equal(themeForMode('system', false), lightTheme);
  assert.equal(themeForMode('system'), lightTheme);
  assert.equal(themeForMode('system', null), lightTheme);
});
