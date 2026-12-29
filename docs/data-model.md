# Data Model (domain overview)

This describes the domain the Prisma schema in `apps/api` implements; the
schema file is the source of truth for exact fields. PostgreSQL 16, UUID
primary keys, `createdAt`/`updatedAt` on all tables, soft-delete where
user-generated content or audit history matters.

## Areas

| Area | Core entities | Notes |
|---|---|---|
| Identity | `User`, `Profile`, `RefreshToken`, `Role` (enum: learner, author, reviewer, admin) | Argon2id password hash; refresh tokens stored hashed, rotated, revocable per device |
| Courses | `Course` (CEFR level), `Unit`, `Lesson`, `Exercise`, `ExerciseOption` | Content has publish state + version (cms-content-lifecycle.md); MVP levels A1–B1, schema allows A0–C2 |
| Dictionary | `DictionaryEntry`, `Example`, `SavedWord` | Headword, POS, IPA, definitions (en/fa), collocations, audio URL |
| Progress | `LessonAttempt`, `ExerciseAttempt`, `DailyGoal`, `Streak`, `XpEvent` | Attempts scored server-side; XP is an append-only event log, totals derived |
| Studio / SRS | `Flashcard`, `ReviewLog`, `Note` | SRS scheduling fields (interval, ease, due date) per shared SRS logic |
| AI | `AiConversation`, `AiMessage`, `AiUsage` | Persona id, token/usage accounting per user/day for quotas; no provider keys stored |
| Speech | `SpeechAttempt`, `ListeningExercise` | Audio in object storage, DB holds refs + scores/status of async jobs |
| Exams | `Exam`, `ExamSection`, `ExamAttempt` | Timed attempts, band scores; answer keys never sent pre-submit |
| Community | `Post`, `Comment`, `Group`, `GroupMember`, `Report`, `Block` | Visibility + moderation state on every UGC row |
| Gamification | `Badge`, `UserBadge`, `LeaderboardEntry` | Derived from XP events; leaderboards opt-in |
| Billing | `Plan`, `Subscription`, `Entitlement`, `StoreReceipt` | Server-verified receipts; entitlement checks read this, not client claims |
| CMS / i18n | `ContentVersion`, `Translation` | Draft/review/published, per-locale strings (fa/en first) |
| Sync | `SyncChange`, `DownloadPack` | Change feed with monotonic sequence for offline clients |

## Conventions

- CEFR level is an enum `A0|A1|A2|B1|B2|C1|C2` matching `packages/shared`.
- Money/plan limits are integers (minor units / counts), never floats.
- Timestamps UTC; learner-local dates (streaks, daily goals) computed with the
  user's stored timezone.
- Indexes on foreign keys, `(userId, dueAt)` for SRS, `(status, publishedAt)`
  for content, and unique constraints for idempotency keys on sync/billing.
- Migrations via Prisma Migrate; never edit a shipped migration.
