import { palette, radius, spacing, touchTarget, typography } from '@lingora/design-tokens';

/**
 * Two-layer token model:
 *   Layer 1 (core): @lingora/design-tokens palette/spacing/radius/typography.
 *   Layer 2 (semantic): lightTheme/darkTheme + the aliases below, which is
 *   what components should consume. Components never hard-code hex values.
 *
 * Scales (design-system rules applied to mobile):
 * - Spacing: only 4/8/16/24/32/48 from the token scale (12 available as
 *   `spacingStep12` for dense rows). No arbitrary margins/paddings.
 * - Radius: sm 8 / md 14 / lg 20 / pill. Nested-radius rule: an inner
 *   element's radius ≈ outer radius − gap (e.g. options inside a lg card
 *   use md), so corners stay concentric.
 * - Type: 12 caption / 16 body / 18 subtitle / 24 title (token scale;
 *   14/20/30 reserved steps documented here for future components).
 * - Contrast: body text ≥ 4.5:1 in both themes (deepNavy on softGray,
 *   white on deepNavy, gray600/gray400 muted on their surfaces).
 *   Primary actions always use electricPurple with white text (≈5.9:1);
 *   the dark theme's lighter purple400 is for text/icons on navy, NOT as a
 *   button background under white text (that pairing fails 4.5:1).
 * - Touch targets ≥ 44pt (see Button/Card/option/input minHeight).
 */
export const semantic = {
  primaryAction: palette.electricPurple,
  onPrimaryAction: palette.white,
  success: palette.success,
  warning: palette.warning,
  danger: palette.danger,
} as const;

export const spacingStep12 = 12;
export const minTouchTarget = touchTarget.min;
export { palette, radius, spacing, typography };
