// Tests run against the built dist (the test script builds first), so they
// validate the exact CJS/ESM artifacts consumers load — not the TS sources.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as esm from '../dist/esm/index.js';
import {
  scheduleSrs, initialSrs, scoreQuiz, calculateStreak, hasEntitlement,
  withinQuota, TUTORS, isWithinMvp, recommendNextLesson, recommendNextLessons,
  hasAtLeastRole, isRole, evaluateToken, isTokenValid, isTokenExpired,
} from '../dist/esm/index.js';

const require = createRequire(import.meta.url);
const cjs = require('../dist/cjs/index.js');

test('dual build: CJS require and ESM import expose the same API', () => {
  assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort());
  assert.equal(cjs.calculateStreak(['2026-01-01'], '2026-01-01'), 1);
  assert.equal(typeof cjs.recommendNextLesson, 'function');
});

test('SRS: good grades grow interval, lapse resets', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  let s = scheduleSrs(initialSrs(now), 5, now); assert.equal(s.intervalDays, 1);
  s = scheduleSrs(s, 5, now); assert.equal(s.intervalDays, 6);
  s = scheduleSrs(s, 5, now); assert.ok(s.intervalDays > 6);
  s = scheduleSrs(s, 1, now); assert.equal(s.repetitions, 0); assert.equal(s.intervalDays, 1);
});

test('quiz scoring + weak skills', () => {
  const r = scoreQuiz([
    { questionId: '1', selectedOptionId: 'a', correctOptionId: 'a', skill: 'grammar' },
    { questionId: '2', selectedOptionId: 'b', correctOptionId: 'a', skill: 'grammar' },
    { questionId: '3', selectedOptionId: null, correctOptionId: 'a', skill: 'vocabulary' },
  ]);
  assert.equal(r.correct, 1); assert.equal(r.scorePercent, 33);
  assert.deepEqual(r.weakSkills.sort(), ['grammar', 'vocabulary']);
});

test('streak', () => {
  assert.equal(calculateStreak(['2026-01-01', '2026-01-02', '2026-01-03'], '2026-01-03'), 3);
  assert.equal(calculateStreak(['2026-01-01'], '2026-01-03'), 0);
});

test('entitlements + quotas', () => {
  assert.equal(hasEntitlement('free', 'exam-simulations'), false);
  assert.equal(hasEntitlement('premium', 'exam-simulations'), true);
  assert.equal(withinQuota('free', 'aiMessagesPerDay', 20), false);
});

test('tutors + CEFR MVP', () => {
  assert.equal(TUTORS.length, 9);
  assert.equal(isWithinMvp('B1'), true);
  assert.equal(isWithinMvp('C1'), false);
});

const LESSONS = [
  { id: 'a1-1', level: 'A1', order: 1, skill: 'grammar' },
  { id: 'a1-2', level: 'A1', order: 2, skill: 'vocabulary', prerequisiteIds: ['a1-1'] },
  { id: 'a2-1', level: 'A2', order: 1, skill: 'grammar' },
  { id: 'a2-2', level: 'A2', order: 2, skill: 'listening' },
  { id: 'b1-1', level: 'B1', order: 1, skill: 'grammar' },
  { id: 'b2-1', level: 'B2', order: 1, skill: 'grammar' },
];

test('next lesson: current level first, prerequisites and completion respected', () => {
  const input = { currentLevel: 'A2', completedLessonIds: ['a1-1'], lessons: LESSONS };
  assert.equal(recommendNextLesson(input).id, 'a2-1');
  // a2 done -> lower-level gap (a1-2, now unlocked) before promoting to B1.
  const later = { ...input, completedLessonIds: ['a1-1', 'a2-1', 'a2-2'] };
  assert.deepEqual(recommendNextLessons(later).map((l) => l.id), ['a1-2', 'b1-1']);
  // B2 is two levels above A2: never recommended yet.
  assert.ok(!recommendNextLessons(input, 10).some((l) => l.id === 'b2-1'));
  // Locked prerequisite: a1-2 unavailable until a1-1 is completed.
  const fresh = { currentLevel: 'A1', completedLessonIds: [], lessons: LESSONS };
  assert.deepEqual(recommendNextLessons(fresh).map((l) => l.id), ['a1-1', 'a2-1', 'a2-2']);
  assert.equal(recommendNextLesson({ ...fresh, lessons: [] }), null);
});

test('next lesson: weak skills boosted within the current level', () => {
  const input = {
    currentLevel: 'A2', completedLessonIds: ['a1-1', 'a1-2'],
    lessons: LESSONS, weakSkills: ['listening'],
  };
  assert.equal(recommendNextLesson(input).id, 'a2-2');
});

test('RBAC: viewer < editor < admin, unknown roles fail closed', () => {
  assert.equal(hasAtLeastRole('viewer', 'viewer'), true);
  assert.equal(hasAtLeastRole('viewer', 'editor'), false);
  assert.equal(hasAtLeastRole('editor', 'viewer'), true);
  assert.equal(hasAtLeastRole('editor', 'admin'), false);
  assert.equal(hasAtLeastRole('admin', 'admin'), true);
  assert.equal(hasAtLeastRole(null, 'viewer'), false);
  assert.equal(hasAtLeastRole(undefined, 'viewer'), false);
  assert.equal(hasAtLeastRole('superuser', 'viewer'), false);
  assert.equal(isRole('editor'), true);
  assert.equal(isRole(''), false);
});

test('token decisions: expiry boundary, single-use, revoked, invalid', () => {
  const now = new Date('2026-01-01T12:00:00Z');
  const future = '2026-01-01T13:00:00Z';
  assert.deepEqual(evaluateToken({ expiresAt: future }, now), { valid: true });
  // Invalid at the expiry instant itself (JWT exp semantics).
  assert.deepEqual(
    evaluateToken({ expiresAt: now.toISOString() }, now),
    { valid: false, reason: 'expired' },
  );
  assert.equal(isTokenExpired(future, now), false);
  // Single-use replay is rejected even before expiry; opt-out allows reuse.
  const used = { expiresAt: future, usedAt: '2026-01-01T11:00:00Z' };
  assert.deepEqual(evaluateToken(used, now), { valid: false, reason: 'already-used' });
  assert.equal(isTokenValid(used, now, { singleUse: false }), true);
  // Revoked outranks already-used/expired; garbage expiry is invalid.
  assert.deepEqual(
    evaluateToken({ expiresAt: future, usedAt: now, revokedAt: now }, now),
    { valid: false, reason: 'revoked' },
  );
  assert.deepEqual(
    evaluateToken({ expiresAt: 'not-a-date' }, now),
    { valid: false, reason: 'invalid' },
  );
  // Clock skew tolerates a just-expired token.
  const justExpired = { expiresAt: '2026-01-01T11:59:30Z' };
  assert.equal(isTokenValid(justExpired, now), false);
  assert.equal(isTokenValid(justExpired, now, { clockSkewMs: 60_000 }), true);
});

import {
  SCENARIOS, scenarioById, FEEDBACK_MODES, STRUCTURED_FEEDBACK_MODES,
  DIFFICULTY_LEVELS, assessSpeech, normalizeSpeechText, buildWeaknessReport,
} from '../dist/esm/index.js';

test('scenarios: six public scenarios, no prompt-shaped fields', () => {
  assert.deepEqual(SCENARIOS.map((s) => s.id),
    ['travel', 'job-interview', 'restaurant', 'doctor', 'shopping', 'small-talk']);
  for (const s of SCENARIOS) {
    assert.deepEqual(Object.keys(s).sort(), ['description', 'id', 'minLevel', 'title']);
  }
  assert.equal(scenarioById('doctor').minLevel, 'A2');
  assert.equal(scenarioById('nope'), undefined);
  assert.deepEqual([...DIFFICULTY_LEVELS], ['easy', 'standard', 'challenge']);
  assert.equal(FEEDBACK_MODES[0], 'chat');
  assert.equal(STRUCTURED_FEEDBACK_MODES.length, 5);
  assert.ok(!STRUCTURED_FEEDBACK_MODES.includes('chat'));
});

test('speech scoring: perfect, substituted, missing and extra words', () => {
  const perfect = assessSpeech({ transcript: 'I would like a coffee please', targetText: "I'd like a coffee, please." });
  assert.equal(perfect.wordAccuracy, 100);
  assert.equal(perfect.completeness, 100);
  assert.equal(perfect.overallScore, 100);
  assert.equal(perfect.wordsPerMinute, null);

  const r = assessSpeech({ transcript: 'I want coffee now', targetText: 'I want a coffee' });
  assert.deepEqual(r.matchedWords, ['i', 'want', 'coffee']);
  assert.deepEqual(r.missingWords, ['a']);
  assert.deepEqual(r.extraWords, ['now']);
  assert.equal(r.wordAccuracy, 75); // 3 / max(4, 4)
  assert.equal(r.completeness, 75);
  assert.deepEqual(r.perWord[2], { word: 'a', status: 'missing', heard: null });

  const sub = assessSpeech({ transcript: 'the cat sat', targetText: 'the dog sat' });
  assert.deepEqual(sub.perWord[1], { word: 'dog', status: 'substituted', heard: 'cat' });
  assert.equal(sub.completeness, 100); // attempted every target word
  assert.equal(sub.wordAccuracy, 67);

  const empty = assessSpeech({ transcript: '', targetText: 'hello world' });
  assert.equal(empty.wordAccuracy, 0);
  assert.deepEqual(empty.missingWords, ['hello', 'world']);
  assert.equal(normalizeSpeechText("Don't stop!"), 'do not stop');
});

test('speech scoring: fluency from duration and word timings', () => {
  // 10 words in 5s = 120 wpm -> comfortable band.
  const target = 'one two three four five six seven eight nine ten';
  const paced = assessSpeech({ transcript: target, targetText: target, durationMs: 5000 });
  assert.equal(paced.wordsPerMinute, 120);
  assert.equal(paced.fluencyScore, 100);
  // 10 words in 30s = 20 wpm -> slow.
  const slow = assessSpeech({ transcript: target, targetText: target, durationMs: 30000 });
  assert.equal(slow.wordsPerMinute, 20);
  assert.ok(slow.fluencyScore < 30);
  assert.ok(slow.overallScore < paced.overallScore);
  // Long pauses in timings reduce fluency even at a good average pace.
  const timings = target.split(' ').map((word, i) => ({
    word, startMs: i * 400 + (i > 4 ? 3000 : 0), endMs: i * 400 + (i > 4 ? 3000 : 0) + 300,
  }));
  const pausy = assessSpeech({ transcript: target, targetText: target, wordTimings: timings });
  assert.ok(pausy.wordsPerMinute > 0);
  assert.ok(pausy.fluencyScore < 100);
});

test('weakness report: aggregates signals, ranks weakest, maps recommendations', () => {
  const report = buildWeaknessReport({
    attempts: [
      { weakSkills: ['grammar', 'vocabulary'], scorePercent: 40 },
      { weakSkills: ['grammar'], scorePercent: 50 },
    ],
    examAttempts: [{ scorePercent: 55 }],
    skillProgress: [
      { skill: 'listening', mastery: 0.3, xp: 120 },
      { skill: 'reading', mastery: 0.95, xp: 900 },
      { skill: 'speaking', mastery: 0, xp: 0 }, // untouched: ignored
    ],
    aiFeedbackIssueTypes: ['grammar', 'word-choice', 'grammar', 'mystery-type'],
  });
  const skills = report.weakSkills.map((w) => w.skill);
  assert.ok(skills.includes('grammar'));
  assert.ok(skills.includes('listening'));
  assert.ok(skills.includes('exam'));
  assert.ok(!skills.includes('reading'));
  assert.ok(!skills.includes('speaking'));
  // Sorted weakest (lowest proficiency) first.
  const scores = report.weakSkills.map((w) => w.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => a - b));
  for (const w of report.weakSkills) assert.ok(w.evidence.length > 0);
  const kinds = report.recommendations.map((r) => r.kind);
  assert.ok(report.recommendations.length > 0 && report.recommendations.length <= 6);
  assert.ok(kinds.includes('listening') || kinds.includes('exercise'));
  for (const r of report.recommendations) {
    assert.ok(r.id.startsWith('rec-'));
    assert.ok(r.route.includes('skill='));
    assert.ok(r.title.length > 0 && r.reason.length > 0);
  }
  // No signals -> no invented weaknesses.
  assert.deepEqual(buildWeaknessReport({}), { weakSkills: [], recommendations: [] });
  // Strong everywhere -> nothing weak.
  const strong = buildWeaknessReport({
    skillProgress: [{ skill: 'grammar', mastery: 0.9, xp: 500 }],
    examAttempts: [{ scorePercent: 92 }],
  });
  assert.deepEqual(strong.weakSkills, []);
});
