# Freemium & Entitlements

Plan definitions live in `packages/shared` (`PLANS`) and are enforced
server-side; this doc is the product contract. Phase 4 for billing, model
exists from Phase 0/1.

## Plans

| | Free | Premium |
|---|---|---|
| Core courses (A1–B1 MVP) | ✅ | ✅ |
| Dictionary | Basic | Advanced (collocations, word families, extra examples) |
| Daily goals / streaks | ✅ | ✅ |
| AI tutor messages | 20/day | 1000/day |
| AI voice | 5 min/day | 120 min/day |
| Offline downloads | 5 packs | Effectively unlimited |
| Flashcards | 200 | Effectively unlimited |
| Exam simulations | — | ✅ |
| Pronunciation analysis | — | ✅ |

Exact numbers are the `limits`/`features` in `packages/shared/src/entitlements.ts`;
change them there, not in UI code.

## Enforcement

- `hasEntitlement(plan, feature)` / `withinQuota(plan, key, used)` in shared
  for display; the API re-checks against the user's server-side subscription
  on every gated request and returns `ENTITLEMENT_REQUIRED` / `QUOTA_EXCEEDED`.
- Quota counters (AI messages/voice) are server-side per user per day
  (learner timezone), reset documented in the UI.
- Downgrade: content already downloaded stays readable until pack expiry;
  no new premium downloads; flashcards above the free cap become read-only,
  never deleted.

## Billing extension points (not wired yet)

- **Apple IAP / Google Play Billing** for in-app subscriptions: client
  purchases, server verifies receipts / server notifications (App Store
  Server Notifications, Play RTDN), then grants entitlement.
- **Web payments** (e.g. Stripe) for web/CMS-adjacent checkout where store
  rules allow; same server-side entitlement grant path.
- Trials, grace periods, refunds/chargebacks, and family plans are handled
  as subscription-state transitions, never as client-side flags.
- Prices are store-configured per region; the app displays store prices,
  never hard-coded amounts.
