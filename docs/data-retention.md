# Data retention, export & deletion

> Draft for product/legal review. Retention periods below are the
> **implemented defaults / proposals**; final periods need legal sign-off
> per launch jurisdiction.

## Data rights endpoints (implemented)

Authenticated, own-data only (user id from the access token):

| Endpoint | Behaviour |
|---|---|
| `GET /api/v1/privacy/export` | JSON download (`lingora-data-export.json`): profile, progress, attempts, saved words/flashcards/SRS, exam attempts, AI conversations + messages, AI usage, speech attempts, friends/groups, community + direct messages, shared posts, reports/blocks, subscriptions/entitlements/transactions (no provider ids/raw receipts), notifications, media metadata (no storage keys), sync records, OAuth providers (no provider ids), goals/challenges, audit actions, consents. Secrets are never exported. Each section caps at 5,000 rows; `truncated` flags capped sections. |
| `GET /api/v1/privacy/consents` | Current states for `analytics`, `aiProcessing`, `crashReporting`, `marketing` (default **false** = opt-in) + policy version. |
| `PUT /api/v1/privacy/consents` | Grant/revoke; each change is ledgered with policy version + timestamp. |
| `GET/PATCH /api/v1/privacy/preferences` | Profile visibility / progress sharing / messaging policy / locale / timezone. |
| `DELETE /api/v1/privacy/account` | Body `{ "confirm": "DELETE" }`. See deletion flow. Legacy `DELETE /users/me` delegates to the same flow. |

## Deletion flow (implemented)

1. **Immediately:** account soft-deleted (`status=deleted`, `deletedAt`),
   all sessions revoked, email/password-reset tokens and OTP challenges
   consumed, device push tokens + names cleared.
2. **Immediately and irreversibly:** community messages, shared posts and
   sent direct messages are anonymised in place (`[deleted]`), profile
   becomes "Deleted user" with private visibility. Client confirmation copy
   must warn about this. Rows remain during the grace period so other
   people's threads do not break.
3. **After `ACCOUNT_DELETION_GRACE_DAYS` (default 30):** a delayed BullMQ
   job (`privacy` queue, `purge-account`, idempotent job id) purges:
   learning/AI/speech/social rows hard-deleted, sessions/devices/OAuth/
   tokens deleted, community rows removed, media detached + soft-deleted
   (object-storage deletion is the media worker's job), and the User row
   anonymised in place (email/phone/password hash cleared).
   Subscriptions/transactions/entitlements are retained as an unlinkable
   billing tombstone for legal/financial retention.
4. **Honesty:** if Redis is unset the purge job cannot be queued and the
   API response says `purgeScheduled: false`; an operator/cron must run
   `PrivacyService.purgeDueAccounts()`. There is **no BullMQ worker
   entrypoint yet** — building `src/worker.ts` (privacy, notifications,
   media queues) is a required external step before relying on scheduled
   purges in production.

## Proposed retention schedule (for legal review)

| Data | Retention | Mechanism |
|---|---|---|
| Account + profile | Until deletion + grace (30d) | Deletion flow above |
| Learning progress, SRS, attempts | Until deletion + grace | Purge |
| AI conversations/messages | Until user deletes conversation or account + grace | Soft-delete + purge |
| AI usage rows (tokens/cost) | 13 months, then aggregate/delete | **Not yet automated** |
| Speech attempts/transcripts | Until deletion + grace | Purge |
| Community/DM content | Anonymised at deletion; removed at purge | Deletion flow |
| Reports/moderation | 24 months after resolution (safety/legal) | **Not yet automated** |
| Billing transactions | Per tax law of launch jurisdiction (often 5–10y) | Tombstone retained |
| Audit logs | 24 months | **Not yet automated** |
| Sessions/devices | Revoked at deletion; rows deleted at purge; expired sessions pruned | **Prune job TODO** |
| Sync records | Until deletion + grace | Purge |
| Backups | 30 days rolling; deletions propagate on restore+replay | **Infra TODO** |
| Logs/metrics | Logs 30d, metrics 15d (local Prometheus default) | Platform config |

## Schema gaps (no schema edits this phase — recommended follow-ups)

- **No `ConsentRecord` model.** Consent is ledgered in `AuditLog`
  (`entityType='consent'`, action `consent.<key>.granted|revoked`,
  metadata `{policyVersion}`). Works, but a dedicated model with
  `(userId, key, policyVersion)` uniqueness + source would be cleaner.
  Consent is recorded but **not yet enforced** as a gate on AI/analytics
  features — product decision + enforcement hooks are pending.
- **No `DeletionRequest` / legal-hold model.** Deletion state lives on
  `User.deletedAt/status` + audit rows; legal holds cannot currently
  suspend a purge.
- **`Transaction`/`Subscription` cascade from `User`**, so hard-deleting
  the User row would destroy billing records — hence the tombstone design.
  A schema change (`onDelete: SetNull` + retained pseudonymous id) would
  allow true hard deletion.
- Several personal tables lack `deletedAt`; purge uses hard deletes there.
- Export is synchronous JSON; very large accounts will need an async
  export job + signed download link (section caps flag truncation today).
