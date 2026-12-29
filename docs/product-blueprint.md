# LINGORA Product Blueprint

Every requested area, mapped to a module and a phase. Nothing is dropped;
later-phase items are explicitly scheduled, not silently omitted.

Phases: **0/1 Foundation (now)** · **2 Core learning** · **3 AI & speech** ·
**4 Community, exams & subscriptions** · **5 Scale & polish**.

Status key: `Foundation` = skeleton/tokens/docs exist · `Planned` = designed,
not built · `Blocked` = waiting on an external decision/approval.

| # | Area | Module(s) | Phase | Status |
|---|---|---|---|---|
| 1 | Identity (brand, Premium Hybrid, Learn Beyond Limits) | `packages/design-tokens`, mobile theme, CMS theme | 0/1 | Foundation — tokens defined; logo/app-icon/brand assets pending |
| 2 | Courses (CEFR A1–B1 MVP → A0–C2, units/lessons/exercises) | `apps/api` courses module, mobile Learn tab, CMS courses | 2 (schema/shell 0/1) | Planned — data model designed, content not authored |
| 3 | AI + tutors (multi-provider gateway, 9 personas) | `apps/api` ai-gateway module, `packages/shared` tutors | 3 (adapter design 0/1) | Blocked — needs `AI_BASE_URL` + `AI_MODEL` + key in Secure Vault |
| 4 | Dictionary (smart, examples, IPA, audio, save-to-flashcards) | `apps/api` dictionary, mobile Practice, CMS vocabulary | 2 | Planned |
| 5 | Speech & listening (TTS/STT, pronunciation, shadowing, dictation) | `apps/api` speech + BullMQ jobs, mobile Practice | 3 | Planned — provider choice pending |
| 6 | Exam center (IELTS/TOEFL-style, timed, band scoring) | `apps/api` exams, mobile Learn/Practice | 4 | Planned |
| 7 | Dashboard (progress, streaks, goals, CEFR estimate) | `apps/api` progress, mobile Home/Profile | 2 | Planned |
| 8 | Personal studio (notes, flashcards/SRS, saved words, uploads) | `apps/api` studio, `packages/shared` SRS, mobile Profile | 2 | Foundation — SRS logic in shared; UI/API planned |
| 9 | Community (feed, groups, challenges, moderation) | `apps/api` community, mobile Community tab | 4 | Planned — privacy/report/block designed in security doc |
| 10 | Gamification (XP, levels, streaks, badges, leaderboards) | `apps/api` gamification, `packages/shared` scoring | 2–4 | Foundation — scoring logic in shared |
| 11 | Auth & security (JWT rotation, Argon2id, RBAC) | `apps/api` auth/users, CMS RBAC gate | 0/1–2 | Foundation — design complete; see security-privacy.md |
| 12 | Subscriptions (freemium, IAP + web payments) | `apps/api` billing/entitlements, `packages/shared` plans | 4 (entitlement model 0/1) | Foundation — plan limits defined; store billing not wired |
| 13 | Offline (SQLite, download packs, sync queue) | mobile local DB + sync, `apps/api` sync endpoints | 2–3 | Planned — design in offline-sync.md |
| 14 | UI/UX (5 tabs, RTL/LTR fa/en, light/dark/system, states) | `apps/mobile`, `packages/design-tokens` | 0/1–2 | Foundation — tokens + rules; screens in progress separately |
| 15 | Architecture (pnpm/Turbo, NestJS monolith, PG/Redis) | whole repo, `infra/` | 0/1 | Foundation — see architecture.md |
| 16 | CMS (content authoring, review/publish, i18n) | `apps/cms`, `apps/api` content module | 0/1 skeleton, 2 workflow | Foundation — list shells; auth/RBAC TODO wired to API |
| 17 | Design-skill install (`elayadesign/ai-design-skills`) | `~/workspace/custom-skills/` (outside repo) | 0/1 | **Done** — cloned at commit `456d9e0d`; `landing-page-design` + `figma-designer` manually installed, hash-verified, no scripts executed. Landing-page/Figma skills, not a mobile design system; transferable principles adopted, user spec wins on conflicts (design-system.md) |
| 18 | AI connection (provider key/base URL/model) | `apps/api` ai-gateway env | 3 | **Blocked** — until base URL + model chosen and key stored in Secure Vault/env; never in mobile/chat |
| 19 | Quality (tests, CI gates, definition of done) | `.github/workflows`, per-package tests | 0/1 | Foundation — CI skeleton; coverage grows per phase |
| 20 | Final goal (store-ready A0–C2 ecosystem) | all | 5 | Planned — exit criteria in roadmap.md |

## Principles

- **Honest status over demo-ware.** No fake data presented as real; seed/demo
  content is always labeled.
- **Server-authoritative** for entitlements, scores, and exam results;
  offline-first only where conflict rules are defined (offline-sync.md).
- **Persian/English first**, full RTL/LTR; architecture must not hard-code
  either language or direction.
- **Freemium with real limits** enforced server-side (freemium-entitlements.md).

## Final status matrix (Phase 5, 2026-12-29)

Status key: **Live-ready code** = implemented + tested, needs only normal
deployment · **Credential-blocked** = code complete, honest 503 until server
credentials configured · **Environment-blocked** = needs DB/device/store/legal
outside this workspace · **Starter content** = authored starter units,
labelled, not a full curriculum.

| # | Area | Status |
|---|---|---|
| 1 | Identity / Premium Hybrid | Live-ready code; placeholder icon/splash replaceable, final brand artwork pending |
| 2 | Courses A0–C2 | Starter content (7 courses/42 lessons) + placement test; full curriculum authoring via CMS pending |
| 3 | AI + 9 tutors | Credential-blocked (AI_BASE_URL/AI_MODEL/AI_API_KEY server env) |
| 4 | Dictionary | Live-ready code; 56 starter entries, CMS expansion pending |
| 5 | Speech & listening | On-device TTS/recording/scoring live-ready; server STT/TTS credential-blocked |
| 6 | Exam center IELTS/TOEFL | Live-ready code; starter mocks labelled non-official |
| 7 | Dashboard analytics | Live-ready code (API + Home charts); live-DB verification environment-blocked |
| 8 | Personal studio | Live-ready code (API + mobile, offline fallback labelled) |
| 9 | Community | Live-ready code; WebSocket realtime deferred (REST polling) |
| 10 | Gamification | Live-ready code |
| 11 | Auth & security | Live-ready code; OAuth/mail/SMS provider credentials pending |
| 12 | Subscriptions/payments | Credential-blocked (Apple/Google/Stripe env); Apple JWS x5c pending |
| 13 | Offline | Live-ready code; device QA environment-blocked |
| 14 | UI/UX RTL/LTR themes | Live-ready code; device a11y pass pending |
| 15 | Architecture | Live-ready code; live PG/Redis deployment environment-blocked |
| 16 | CMS | Live-ready code (RBAC, moderation, publish workflow) |
| 17 | Design-skill install | Done (see table above) |
| 18 | AI connection | Credential-blocked — base URL/model + Secure Vault key required |
| 19 | Quality | 295 tests pass; CI + release workflow; pnpm audit registry-blocked here |
| 20 | Store-ready ecosystem | Release config/checklist/listings ready; store accounts, legal review, device QA, live credentials/DB remain |
