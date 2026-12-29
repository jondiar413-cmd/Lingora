// Placement estimation tests run against the built dist (test script builds
// first), like shared.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimatePlacement, CEFR_LEVELS } from '../dist/esm/index.js';

/** Build answers: for each level, `correct` of `total` items right. */
function answers(spec, skill = 'grammar') {
  const out = [];
  for (const [level, [correct, total]] of Object.entries(spec)) {
    for (let i = 0; i < total; i += 1) {
      out.push({ level, skill, correct: i < correct });
    }
  }
  return out;
}

test('placement: no answers evidences nothing -> A0, low confidence', () => {
  const r = estimatePlacement([]);
  assert.equal(r.level, 'A0');
  assert.equal(r.recommendedStartLevel, 'A0');
  assert.equal(r.nextLevel, 'A1');
  assert.equal(r.confidence, 'low');
  assert.equal(r.totalQuestions, 0);
  assert.equal(r.perLevel.length, CEFR_LEVELS.length);
  assert.ok(r.perLevel.every((l) => l.accuracyPercent === null && !l.mastered));
});

test('placement: failing the lowest tested level estimates one below it', () => {
  // A0 itself not mastered -> stays A0.
  assert.equal(estimatePlacement(answers({ A0: [1, 4], A1: [0, 4] })).level, 'A0');
  // Test that starts at A1 and is failed -> A0.
  assert.equal(estimatePlacement(answers({ A1: [1, 4], A2: [0, 4] })).level, 'A0');
  // Test that starts at B1 and is failed -> A2 (below B1, not evidenced higher).
  assert.equal(estimatePlacement(answers({ B1: [1, 4] })).level, 'A2');
});

test('placement: contiguous mastery run sets the level; guessing higher cannot skip a failed level', () => {
  const r = estimatePlacement(answers({
    A0: [4, 4], A1: [3, 4], A2: [3, 4], B1: [1, 4], B2: [4, 4], C1: [4, 4], C2: [0, 4],
  }));
  assert.equal(r.level, 'A2'); // B1 failed, so B2/C1 success does not promote
  assert.equal(r.nextLevel, 'B1');
  assert.equal(r.borderline, false); // B1 at 25%
  assert.notEqual(r.confidence, 'high'); // inversion lowers confidence
});

test('placement: mastery threshold is 70% and borderline is 50-69% on the next level', () => {
  const r = estimatePlacement(answers({
    A0: [7, 10], A1: [7, 10], A2: [6, 10], B1: [0, 4],
  }));
  assert.equal(r.level, 'A1'); // exactly 70% masters; 60% does not
  assert.equal(r.borderline, true); // A2 at 60%
  assert.match(r.rationale, /borderline/);
});

test('placement: mastering everything reaches C2 with no next level', () => {
  const spec = Object.fromEntries(CEFR_LEVELS.map((l) => [l, [4, 4]]));
  const r = estimatePlacement(answers(spec));
  assert.equal(r.level, 'C2');
  assert.equal(r.nextLevel, null);
  assert.equal(r.scorePercent, 100);
  assert.equal(r.confidence, 'high'); // 28 items, 7 levels, consistent
});

test('placement: per-skill scores, weak skills and overall score', () => {
  const r = estimatePlacement([
    ...answers({ A0: [4, 4], A1: [4, 4] }, 'grammar'),
    ...answers({ A0: [1, 4], A1: [1, 4] }, 'listening'),
  ]);
  // Per level: 5/8 = 63% -> neither A0 nor A1 mastered -> A0.
  assert.equal(r.level, 'A0');
  assert.equal(r.correctCount, 10);
  assert.equal(r.totalQuestions, 16);
  assert.equal(r.scorePercent, 63);
  assert.deepEqual(r.weakSkills, ['listening']);
  const listening = r.perSkill.find((s) => s.skill === 'listening');
  assert.equal(listening.accuracyPercent, 25);
});

test('placement: untested levels above the run stop promotion; partial evidence is lower confidence', () => {
  const r = estimatePlacement(answers({ A0: [4, 4], A1: [4, 4] }));
  assert.equal(r.level, 'A1');
  assert.equal(r.nextLevel, 'A2');
  assert.match(r.rationale, /not tested/);
  assert.equal(r.confidence, 'low'); // only 2 levels tested
});
