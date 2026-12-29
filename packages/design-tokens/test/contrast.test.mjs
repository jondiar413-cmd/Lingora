// WCAG 2.x contrast checks for the Premium Hybrid themes.
// Body text pairs must reach 4.5:1 (AA). Accent/status colours that do not
// reach 4.5:1 on white are asserted at their real level and documented as
// large-text / icon / border use only — never body text. If a palette change
// breaks a pair, this test fails instead of silently shipping low contrast.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { palette, lightTheme, darkTheme, touchTarget } from '../dist/esm/index.js';

function luminance(hex) {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const AA_TEXT = 4.5;
const AA_LARGE_OR_UI = 3.0;

test('light theme body-text pairs meet WCAG AA 4.5:1', () => {
  const pairs = [
    [lightTheme.text, lightTheme.background],
    [lightTheme.text, lightTheme.surface],
    [lightTheme.textMuted, lightTheme.background],
    [lightTheme.textMuted, lightTheme.surface],
    [lightTheme.primary, lightTheme.surface], // purple links/labels on white
    [palette.white, palette.electricPurple], // primary button label
    [palette.danger, palette.white], // error text on white
  ];
  for (const [fg, bg] of pairs) {
    assert.ok(contrastRatio(fg, bg) >= AA_TEXT, `${fg} on ${bg} = ${contrastRatio(fg, bg).toFixed(2)} < 4.5`);
  }
});

test('dark theme body-text pairs meet WCAG AA 4.5:1', () => {
  const pairs = [
    [darkTheme.text, darkTheme.background],
    [darkTheme.text, darkTheme.surface],
    [darkTheme.textMuted, darkTheme.background],
    [darkTheme.textMuted, darkTheme.surface],
    [darkTheme.primary, darkTheme.background], // purple400 text/icons on navy
    [darkTheme.primary, darkTheme.surface],
    [darkTheme.accent, darkTheme.background], // cyan300 on navy
  ];
  for (const [fg, bg] of pairs) {
    assert.ok(contrastRatio(fg, bg) >= AA_TEXT, `${fg} on ${bg} = ${contrastRatio(fg, bg).toFixed(2)} < 4.5`);
  }
});

test('accent/status colours on white are large/UI-only (documented limits)', () => {
  // cyanBlue on white is ~2.43:1 — decorative fills/progress only, never text.
  assert.ok(contrastRatio(palette.cyanBlue, palette.white) < AA_LARGE_OR_UI);
  // success/warning on white pass 3:1 (large text/icons) but not 4.5:1 body text.
  for (const colour of [palette.success, palette.warning]) {
    const ratio = contrastRatio(colour, palette.white);
    assert.ok(ratio >= AA_LARGE_OR_UI && ratio < AA_TEXT, `${colour} on white = ${ratio.toFixed(2)}`);
  }
  // White text on purple400 (dark primary) would fail — primary actions must
  // use electricPurple in both themes (see mobile semantic.primaryAction).
  assert.ok(contrastRatio(palette.white, palette.purple400) < AA_TEXT);
});

test('touch target token meets platform minimums', () => {
  assert.ok(touchTarget.min >= 44);
  assert.ok(touchTarget.preferred >= touchTarget.min);
});
