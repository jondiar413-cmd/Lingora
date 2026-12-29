# CMS Content Lifecycle

The CMS (`apps/cms`) is how courses, vocabulary, and exercises are authored.
Learners only ever see **published** content.

## Workflow

```
draft ──submit──▶ in_review ──approve──▶ published ──▶ archived
  ▲                    │
  └──── request changes┘        published ──edit──▶ new draft version
```

1. **Draft** — author creates/edits. Visible only in CMS. Autosaved, with
   author + timestamps.
2. **In review** — a reviewer (not the author, for course content) checks
   level accuracy, answer keys, fa/en translations, audio, and licensing.
3. **Published** — immutable version goes live; mobile/offline packs pick it
   up by version. Editing published content creates a **new draft version**;
   the live version is untouched until the new one is approved.
4. **Archived** — removed from catalog; existing learner progress referencing
   it is preserved.

## Versioning & translation

- Every publish increments the content version; attempts/progress record the
  version they were taken against.
- Translations are per-locale fields (fa/en first) with their own review
  state; a lesson can publish in en while fa is still in review, and the UI
  must say so rather than silently falling back.
- Rollback = republish a previous version (audited), never edit history.

## Roles

| Role | Can |
|---|---|
| `author` | create/edit drafts, submit for review |
| `reviewer` | approve / request changes, publish |
| `admin` | all above + user management, role assignment |

RBAC is enforced by the API; the CMS only hides what the API would reject.
CMS auth is wired to the API (see apps/cms/README.md) — until that lands, the
CMS must not be deployed anywhere reachable.

## Quality gates before publish

- Answer keys present and validated; CEFR level tagged; no placeholder text.
- Audio/image assets have licenses recorded; alt text present.
- Preview as learner (mobile viewport, RTL + LTR, light + dark) checked.
