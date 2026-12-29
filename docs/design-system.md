# Design System — Premium Hybrid

Source of truth: `packages/design-tokens`. Mobile and CMS consume the same
tokens; do not hard-code hex values in components.

## Tokens

| Token | Value | Use |
|---|---|---|
| Deep Navy | `#0B1026` | dark background, light-theme text |
| Electric Purple | `#7C3AED` | primary actions, brand |
| Cyan Blue | `#06B6D4` | accent, progress, highlights |
| White | `#FFFFFF` | light surface, dark-theme text |
| Soft Gray | `#F1F5F9` | light background |
| Success / Warning / Danger | `#16A34A` / `#D97706` / `#DC2626` | semantic states |

Spacing scale 4/8/16/24/32/48; radius 8/14/20/pill; motion 150/250/400 ms.
Themes: **light, dark, and system** — every screen must work in all three;
dark theme uses navy surfaces (`#141B3D`), not pure black.

## Typography (fa/en)

- Latin: Inter (fallback system). Persian/RTL: Vazirmatn (fallback system).
- Scale: caption 12, body 16, subtitle 18, title 24, display 32; weights
  400/500/600/700. Body text never below 14 in learning content.
- Numbers/dates localized; English learning content stays LTR inside RTL UI
  (bidi-isolated), Persian explanations stay RTL inside LTR UI.

## Components (core set)

Buttons (primary/secondary/ghost/destructive), inputs, cards, lesson rows,
progress rings/bars, chips (CEFR level, plan), tab bar (Home, Learn, Practice,
Community, Profile), bottom sheets, toasts, avatars, badges, paywall sheet.
Each component ships with: default, pressed, disabled, focused, and (where
relevant) loading variants — in both themes and both directions.

## Required states — every data screen

- **Loading**: skeleton matching final layout (no spinner-only screens).
- **Empty**: illustration/icon + one-line explanation + primary action.
- **Error**: what failed, retry action; never a raw error code alone.
- **Success**: confirmation + next step (e.g. lesson complete → XP, continue).
- **Offline**: banner + which content is available offline; queued actions
  shown as pending sync.

## RTL/LTR rules

- Use logical properties (`start`/`end`, `marginStart`) — never left/right
  for layout. Mirror directional icons (back, chevrons, progress); do not
  mirror media, clocks, or English text.
- Test every screen in fa (RTL) and en (LTR) before calling it done.

## Accessibility

- Contrast ≥ WCAG AA (4.5:1 body text) in both themes — check purple/cyan on
  navy and on white explicitly.
- Touch targets ≥ 44×44 pt; dynamic type respected; screen-reader labels on
  all interactive elements; color is never the only signal (icons + text).
- Respect reduced-motion: replace slides/springs with fades.

## Motion

Purposeful and brief: state changes and navigation only, 150–400 ms, ease-out
in / ease-in out. Celebrations (streak, level-up) may be richer but skippable.

## Design-skill status (honest)

`github.com/elayadesign/ai-design-skills` contains only two skills —
`landing-page-design` and `figma-designer`. The clone completed at commit
`456d9e0d` and both skills were **manually installed** to
`~/workspace/custom-skills/landing-page-design/SKILL.md` and
`~/workspace/custom-skills/figma-designer/SKILL.md` (hash-verified, no
scripts executed). Installation is **done**.

Scope honesty: these are landing-page and Figma-workflow skills, **not a
mobile design system**. They informed principles only; they did not dictate
LINGORA's design.

Transferable principles adopted:

- **Two-layer color tokens** — core palette → semantic Light/Dark themes
  (already the shape of `packages/design-tokens`).
- **Spacing scale only** — no ad-hoc values off the 4/8/16/24/32/48 scale.
- **Radius scale + nested-radius rule** — inner radius = outer radius minus
  padding, so nested cards/corners stay concentric.
- **Tailwind-like type scale** — a fixed step scale, not arbitrary sizes.
- **Contrast ≥ 4.5:1** for body text in both themes.
- **44pt minimum touch targets.**
- **Complete component states** — default/pressed/disabled/focused/loading.
- **One primary CTA per screen.**

Where the skills conflict with the LINGORA spec, **the user spec wins**:
Premium Hybrid navy/purple/cyan is kept, and landing-page structure, the
Figma workflow, and any no-gradient rules are **not** applied to the mobile
app.
