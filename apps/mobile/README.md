# LINGORA Mobile (`apps/mobile`)

Expo Router + React Native + TypeScript foundation for LINGORA
("Learn Beyond Limits"), the English-learning app (MVP CEFR A1–B1,
roadmap A0–C2). Premium Hybrid design: Deep Navy `#0B1026`,
Electric Purple `#7C3AED`, Cyan Blue `#06B6D4`, White, Soft Gray;
light / dark / system themes; full RTL (fa) / LTR (en) readiness.

## Run

From the monorepo root (pnpm workspace + Turborepo):

```bash
pnpm install          # once, at repo root — installs all workspaces
cp apps/mobile/.env.example apps/mobile/.env.local   # set EXPO_PUBLIC_API_URL
pnpm --filter @lingora/mobile start     # or: cd apps/mobile && pnpm start
# then press a (Android) / i (iOS), or scan the QR code with Expo Go
```

Scripts: `start`, `android`, `ios`, `typecheck` (`tsc --noEmit`),
`lint` (eslint-config-expo), `test` (jest-expo).
Note: `expo-secure-store` / `expo-sqlite` need a development build for
full native behaviour on some setups; Expo Go covers the current screens.

## What is real, seed, or not yet connected

**Real local logic (works offline, unit-testable):**

- Quiz scoring, weak-skill detection — `scoreQuiz` from `@lingora/shared`
  (Practice tab, with per-question explanations).
- Flashcard spaced repetition (SM-2) — `scheduleSrs` / `initialSrs` / `isDue`.
- Streak — `calculateStreak` over persisted activity dates (Home).
- Entitlements/quotas — `hasEntitlement` / `withinQuota` / `PLANS` (Profile).
- Dictionary search — ranked exact/prefix/substring/definition search,
  Persian definitions included (`src/features/dictionary/searchDictionary.ts`,
  with Jest tests). The Dictionary screen queries
  `GET /api/v1/dictionary/search?q=…` live and falls back to the labelled
  local seed entries when the API is unreachable; "Save word" calls
  `POST /dictionary/:id/save` and shows a sign-in prompt on 401.
- Auth screens (`app/auth/login|register|recover`): email/password login
  and registration, verify-email / password-reset *request* entry, OTP
  request/verify, and Google/Apple buttons whose availability comes from
  `GET /auth/oauth/:provider/status` (disabled with the server's reason
  when unconfigured — no fake sign-in). Sessions (access + refresh token
  + user) persist in SecureStore and are restored on launch; the API
  client retries a 401 exactly once after a single-flight
  `POST /auth/refresh` (`src/lib/api.ts`, Jest-tested).
- Placement entry (`app/placement.tsx`): self-assessed A1–B1 starting
  level, persisted locally. A scored placement test is not connected
  yet and the screen says so instead of inventing a result.
- Lesson completion syncs via `POST /learning/lessons/:id/complete` and
  displays `GET /learning/next`; local (guest/offline) completion is
  labelled as device-only when sync fails or needs sign-in.
- Theme system (light/dark/system via `useColorScheme` + persisted zustand
  store), fa/en string dictionaries + `isRTL`, persisted app state
  (SecureStore), typed API client with token storage, timeouts, typed
  errors, and a real NetInfo offline hook (`src/lib/api.ts`).
- Shared UI states: loading / empty / error / offline / skeleton
  (`StateView`), used across screens.

**Seed / dev content (labelled in-app, replaced by CMS/backend):**

- `src/data/seed.ts`: a few A1–B1 courses/chapters/lessons, 5 quiz
  questions, 8 dictionary entries, flashcards derived from them, and
  community group/challenge listings (member counts are 0). Initial
  streak/XP/skill values in the store are dev seeds so the dashboard is
  demonstrable before backend sync.

**Not yet connected (honest placeholders, no fake behaviour):**

- AI tutors: the 9 personas from `@lingora/shared` are listed and
  selectable, but chat is disabled and clearly labelled. There are **no
  fake AI replies** and **no AI API key in the app** — AI will go through
  the backend AI Gateway (`POST /api/v1/ai/chat`); provider keys and
  system prompts stay server-side.
- Community: no messaging/posting/real membership; join/enter are local
  toggles. Needs accounts, moderation, reporting/blocking, privacy controls.
- Billing/subscriptions: plan is read-only; upgrade button is disabled.
- Scored placement test, OAuth in-app flow (no start/callback endpoint
  in the API contract yet), speech/listening, exam center, offline
  downloads (expo-sqlite is in deps for the offline layer), push
  notifications: not in this foundation.
- Note on tooling config: `tsconfig.json` pins `react` *types* to the
  app's own `@types/react` 18 (hoisted React 19 types otherwise break
  JSX checking), `package.json` maps `react` back to the runtime for
  Jest and extends `transformIgnorePatterns` for pnpm's `.pnpm/` layout
  so jest-expo can transform React Native's Flow-typed files.

## Structure

```
app/                  Expo Router routes
  _layout.tsx         QueryClient + ThemeProvider + Stack
  (tabs)/             Home, Learn, Practice, Community, Profile
  lesson/[id].tsx     Seed lesson detail + completion sync + next lesson
  dictionary.tsx      API dictionary search + seed fallback + save word
  auth/               login / register / verify+reset request screens
  placement.tsx       Placement entry (self-assessed level)
  tutors.tsx          9 tutors + honest not-connected chat placeholder
src/
  theme/              ThemeProvider/useTheme + semantic tokens (tokens.ts)
  store/              zustand store (theme, locale, plan, progress), persisted
  data/seed.ts        Clearly-labelled seed content + types
  components/         Screen, Card, Button, ProgressBar, StateView
  features/           auth, dictionary, learning API wiring + tests
  i18n/               fa/en dictionaries, isRTL, I18nManager direction helper
  lib/api.ts          /api/v1 fetch client, SecureStore tokens, offline hook
```

Shared code comes from workspace packages: `@lingora/design-tokens`
(palette/spacing/radius/typography/themes) and `@lingora/shared`
(CEFR, tutors, SRS, scoring, entitlements). Metro is configured for the
monorepo (`watchFolders` = workspace root).

## Design-system rules applied

Transferable principles from the installed design skills, adapted to
mobile (landing-page structure rules, the skills' dark-background list,
and no-gradient rule were intentionally **not** applied — the LINGORA
Premium Hybrid spec wins):

- **Two-layer tokens**: core palette/scales in `@lingora/design-tokens` →
  semantic `lightTheme`/`darkTheme` + `src/theme/tokens.ts` aliases.
  Components consume semantic tokens, never raw hex.
- **Spacing scale only**: 4/8/16/24/32/48 (12 reserved for dense rows).
- **Radius scale + nested-radius rule**: 8/14/20/pill; inner elements use
  a smaller radius than their card so corners stay concentric.
- **Type scale**: 12 caption / 16 body / 18 subtitle / 24 title
  (14/20/30 documented as reserved steps in `tokens.ts`).
- **Contrast ≥ 4.5:1** for body text in both themes. Primary buttons use
  Electric Purple + white in both themes; dark-mode purple400 is for
  text/icons on navy, not a button background under white text.
- **Touch targets ≥ 44pt** (buttons, cards, options, inputs).
- **One primary CTA per screen**; secondary actions are visually quieter.
- **Explicit button states**: default / pressed / disabled / loading
  (`Button` component, with accessibility state).

## RTL / i18n notes

Layouts use logical properties (`marginStart`, `paddingEnd`, row
direction auto-mirrors, `textAlign: 'auto'`) — no hard left/right.
Switching fa/en in Profile saves the locale and calls
`I18nManager.forceRTL`; native layout fully mirrors after an app restart,
and the UI says so instead of pretending the switch was instant.
Fonts (Inter / Vazirmatn per design tokens) are not bundled yet; the app
falls back to system fonts until `expo-font` assets land.

## Security

- No secrets in the app. `.env.example` contains only the public
  `EXPO_PUBLIC_API_URL`. Never add an AI/provider key — all AI goes via
  the backend AI Gateway.
- Auth tokens live in `expo-secure-store`, never in plain storage/logs.
