# Offline & Sync

Goal: lessons, dictionary lookups, and flashcards keep working offline;
progress syncs when connectivity returns. Phase 2–3.

## Local storage (mobile)

- **SQLite** (via Expo SQLite) for structured data: downloaded lessons,
  dictionary subset, flashcards/SRS state, attempts queue, sync metadata.
- Secure storage (Keychain/Keystore) for tokens — never SQLite/plain files.
- Media (audio/images) in app file storage with size accounting and eviction.

## Download packs

- A pack = versioned manifest (course/unit/dictionary slice) + assets,
  fetched from `GET /api/v1/sync/packs/...` with checksums.
- Free plan: limited downloads (`downloads: 5` in shared plans); premium:
  effectively unlimited. Entitlement checked when the pack is issued.
- Packs update incrementally; stale content is marked, not silently trusted.

## Sync queue

- Every offline write (attempt, review, note, saved word) is an outbox row:
  client-generated UUID, entity, operation, payload, client timestamp,
  idempotency key.
- On reconnect: push outbox in order → server applies/validates → pull
  change feed since last sequence → reconcile → clear acknowledged rows.
- Retries with backoff; a permanently rejected row surfaces in UI instead of
  looping forever.

## Conflict resolution — per entity

| Entity | Authority | Rule |
|---|---|---|
| Scores, XP, streaks, exam results | **Server** | Client reports raw answers; server recomputes. Client values never overwrite. |
| Entitlements, subscription state | **Server** | Read-only on client. |
| Course/dictionary content | **Server** | Versioned packs; client replaces wholesale. |
| Flashcards (SRS state) | Last-write-wins per card | Review log is append-only; scheduling recomputed from log where possible. |
| Notes, saved words, profile prefs | Last-write-wins per field/record | Client timestamp + server receipt order as tiebreak; deletions are tombstones. |
| Community posts | Server | Created online only in v1; offline drafts stay local until posted. |

Clock skew: server receipt time bounds client timestamps; LWW comparisons use
`(clientUpdatedAt, deviceId)` deterministically so all devices converge.
