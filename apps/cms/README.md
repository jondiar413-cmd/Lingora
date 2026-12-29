# LINGORA CMS (`apps/cms`)

Next.js (App Router) + React + TypeScript admin for authoring courses,
lessons and vocabulary, and managing users. Premium Hybrid styling
mirrors `packages/design-tokens`.

## Honest status

Phase 2: login-gated CMS with role display, vocabulary CRUD
(list/create/edit/status), lesson editing, and read-only mode for
viewers. All data comes live from the API — **no fake data**; empty and
error states are shown as-is.

## Run

```bash
cp .env.example .env.local   # set NEXT_PUBLIC_API_URL (default http://localhost:3000)
pnpm install                 # from repo root
pnpm --filter @lingora/cms dev   # http://localhost:3001
```

## Auth / RBAC

- Every route except `/login` is gated by `components/AuthGate.tsx`:
  without a session you are redirected to `/login?next=…`. The header
  shows the signed-in user, their role, and a Log out button.
- Login is `POST /api/v1/auth/login`; the returned access token + user
  (with role) are kept in **`sessionStorage`** (tab-scoped, dies with
  the tab — deliberately not localStorage) and sent as
  `Authorization: Bearer …` on every API call (`lib/api.ts`). A 401
  clears the session and the guard returns you to login.
- **Security tradeoff (known, Phase 2):** sessionStorage is readable by
  any JS running on the page, so an XSS bug could exfiltrate the token.
  The stronger design is an **httpOnly cookie set by a Next
  route-handler proxy (BFF)** so the browser never sees the token —
  recommended hardening before public deployment. Until then, keep the
  CMS on a trusted network, keep server token lifetimes short, and
  never put secrets in `NEXT_PUBLIC_*` (only the public API URL).
- RBAC: `viewer` (and `learner`) roles are **read-only** — create/edit/
  status controls render disabled with an explanatory banner. Other
  roles (author/reviewer/editor/admin) can mutate. UI gating is
  cosmetic; the API enforces RBAC and returns 403 regardless.

## Pages

- `/login` — email/password sign-in (the only public route).
- `/` — dashboard with signed-in user/role.
- `/vocabulary` — `GET/POST /cms/vocabulary`,
  `PATCH /cms/vocabulary/:id` (fields and/or status).
- `/lessons` — `PATCH /cms/lessons/:id`; tries `GET /cms/lessons` for a
  pick-list and falls back to manual lesson-ID entry if the API has no
  list endpoint. Blank fields are omitted from the PATCH.
- `/courses` — `GET /courses` list (with session token).
- `/users` — `GET /admin/users` list (admin role enforced by the API).

## API contract assumed

Base: `{NEXT_PUBLIC_API_URL}/api/v1`. List endpoints may return
`{ data: [...] }`, `{ items: [...] }`, or a bare array. Content
lifecycle statuses: `draft → in_review → published → archived`.
See `docs/api-conventions.md` and `docs/cms-content-lifecycle.md`.
