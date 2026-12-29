# Security & Privacy

## Authentication & sessions

- Passwords hashed with **Argon2id** (never stored or logged in plaintext).
- Short-lived access JWTs; **refresh-token rotation** on every use, with
  reuse detection revoking the whole token family. Refresh tokens stored
  hashed, bound to a device/session, revocable (logout, password change,
  "sign out everywhere").
- Email verification and password reset via single-use, expiring tokens.
- OAuth/social sign-in is an extension point, not a Phase 0/1 commitment.

## Authorization

- **RBAC**: `learner`, `author`, `reviewer`, `admin`. CMS requires
  author+; publishing requires reviewer/admin; user management requires admin.
- Every endpoint checks role *and* resource ownership (no IDOR by guessing IDs).
- Entitlements (free vs premium) are checked server-side on every gated
  resource — client UI hiding is cosmetic only.

## Abuse & transport

- Rate limiting (Redis-backed) per IP and per account, stricter on auth,
  AI, and community-write endpoints; `429` with `Retry-After`.
- HTTPS everywhere in staging/production; HSTS; secure headers on CMS/API.
- Input validation at DTO boundary, output encoding in clients, parameterized
  queries via Prisma (no string-built SQL).
- File/audio uploads: type/size limits, virus-scan extension point, private
  object storage with signed URLs.

## Secrets — key rotation warning

- Secrets (`AI_API_KEY`, JWT secrets, DB credentials) come from environment /
  secret manager / Secure Vault only. Never in git, mobile bundles, CMS
  client code, screenshots, or chat.
- **Any key ever shared in chat must be rotated before use** — treat it as
  compromised. `.env.example` files hold empty placeholders only.
- Least-privilege provider keys with spend caps where the provider allows.

## Community privacy & safety

- Profiles are private by default beyond display name/avatar/level; learning
  data is never public unless the learner opts in (e.g. leaderboards).
- **Report and block** on every user/post/comment; blocked users cannot
  contact or see the blocker. Reports go to a moderation queue with audit log.
- UGC has visibility + moderation state; removed content is soft-deleted for
  audit, then purged per retention policy.

## Data rights (GDPR-style)

- Export: user can download their data (profile, progress, studio, AI history).
- Deletion: account deletion cascades/anonymizes personal data within a
  documented window; billing records retained only as legally required.
- Consent: analytics/AI-processing consent recorded with timestamp + version;
  AI conversations are not used to train models unless explicitly opted in
  and the provider contract allows it.
- Data minimization: collect only what learning features need; document
  retention per table before launch (Phase 5 gate).
