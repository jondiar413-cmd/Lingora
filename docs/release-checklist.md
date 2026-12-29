# Release checklist

Nothing ships until every **blocking** item is done or explicitly waived by
the owner. Placeholders in the repo are labelled `REPLACE_WITH_…` /
`.example` / "placeholder" — grep for them before any submission:
`grep -RIn "REPLACE_WITH\|lingora.example\|PLACEHOLDER" apps docs infra .github`

## Identity & accounts (blocking, external)
- [ ] Confirm final bundle id / Android package (currently placeholder
      `com.lingora.app` in app.json). **Cannot change after first submission.**
- [ ] Apple Developer + Google Play Console accounts; App Store Connect app
      record; Play app record.
- [ ] `eas init` → real EAS project id in app.json `extra.eas.projectId`;
      `EXPO_TOKEN` in GitHub secrets / EAS.
- [ ] Fill eas.json submit placeholders (Apple ID, ASC app id, team id;
      Play service-account JSON in `apps/mobile/secrets/`, gitignored).
- [ ] Production API domain + TLS; set `EXPO_PUBLIC_API_URL` per EAS profile
      (replace `.example` hosts); staging environment separate from prod.
- [ ] Store products created (Premium monthly/yearly) and server billing env
      configured (Apple IAP / Google Play / Stripe) with sandbox-tested
      purchase, renewal, cancellation, refund and webhook flows.

## Legal & store (blocking, external)
- [ ] Counsel-approved privacy policy + terms (docs/privacy-policy.md,
      docs/terms.md are drafts) hosted at live URLs; fa + en.
- [ ] Store listing finalised from docs/store-listing.md; claims verified
      against the production build; screenshots from real builds (fa RTL + en).
- [ ] Age-rating questionnaires, Play Data Safety + Apple privacy labels
      completed truthfully (see store-listing.md); iOS privacy manifest
      (`NSPrivacyCollectedDataTypes`) declared.
- [ ] Account-deletion path reachable in-app and, if required, via web URL.
- [ ] Final brand artwork replaces placeholder assets (apps/mobile/assets).
- [ ] Support email/URL staffed; review-response owner named.

## Backend production readiness (blocking)
- [ ] Managed PostgreSQL + Redis; `prisma migrate deploy` run; seed content
      reviewed/published via CMS (not dev seed) in production.
- [ ] Secrets in a secret manager only (DB, JWT, AI/speech, billing, mail/SMS,
      `METRICS_TOKEN`). Rotate any key ever shared in chat before use.
- [ ] `CORS_ORIGINS` = exact CMS origin(s); `TRUST_PROXY` correct for the
      deployment; `NODE_ENV=production` (disables Swagger, requires metrics token).
- [ ] BullMQ **worker entrypoint** running (privacy purge, notifications,
      media) — without it scheduled purges/push do not execute.
- [ ] Backups + restore drill; deletion propagation into backups documented.
- [ ] Sentry projects (api/mobile/cms) created, DSNs set per environment,
      alert rules + on-call owner; Prometheus/Grafana deployed with
      `METRICS_TOKEN` scrape auth; first alerts enabled (docs/observability.md).
- [ ] Rate-limit store moved to Redis before horizontal scaling; load test
      auth/AI/community hot paths.
- [ ] AI/speech provider contracts, spend caps, quota and content-policy
      review; consent enforcement decision (aiProcessing/analytics) implemented.

## App quality gates
- [ ] `pnpm lint && pnpm typecheck && pnpm test` green in CI on the release
      commit (release.yml verify job, incl. `pnpm audit --audit-level=high`).
- [ ] Dependency audit reviewed (docs/dependency-audit.md); major upgrades
      (Nest/Prisma/Expo) planned, not rushed into a release.
- [ ] Accessibility pass on device: VoiceOver/TalkBack through auth, home,
      lesson, AI chat, paywall, settings/privacy; 200% font scaling; RTL fa
      layout; contrast pairs in design-tokens tests green.
- [ ] Permissions audit: only microphone (speaking) requested with fa/en
      rationale; camera/location/contacts/storage blocked on Android;
      notifications opt-in only.
- [ ] Offline/sync, session expiry/refresh, account deletion + export,
      consent toggles tested against staging.
- [ ] Version/build numbers bumped (app.json version, iOS buildNumber,
      Android versionCode; EAS remote versioning is configured).

## Submission
- [ ] Preview build (internal) signed off on real iOS + Android devices.
- [ ] Production build via release workflow / `eas build --profile production`.
- [ ] Submit as **draft/internal track first**; staged rollout (Play % /
      Apple phased release); monitor Sentry, 5xx ratio, AI spend, store reviews.
- [ ] Rollback plan: previous build retained, feature flags/env kill-switches
      for AI/speech/billing, DB migration reversibility reviewed.
