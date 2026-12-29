# API Conventions

Base path: **`/api/v1`**. OpenAPI document generated from NestJS decorators
(Swagger) and served in non-production environments; the OpenAPI spec is the
contract for mobile and CMS clients.

## Requests & validation

- JSON in/out, `Content-Type: application/json`.
- DTOs validated with class-validator / Zod at the boundary; unknown fields
  rejected on write endpoints. Validation errors list field + message.
- IDs are UUIDs. Dates ISO-8601 UTC. CEFR levels as enum strings (`A1`…).
- Idempotency: `Idempotency-Key` header required on billing and sync-push
  writes; safe to retry with the same key.

## Auth headers

```
Authorization: Bearer <access-jwt>
```

Access JWTs are short-lived; refresh uses a rotating refresh token (see
security-privacy.md). CMS/admin endpoints additionally require an admin role.
No API keys are ever embedded in mobile/CMS clients; the AI provider key is
server-env only and never traverses this API.

## Error envelope

Every error, every endpoint:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable summary",
    "details": [{ "field": "email", "message": "must be an email" }],
    "requestId": "req_..."
  }
}
```

Stable machine `code`s (e.g. `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`,
`QUOTA_EXCEEDED`, `ENTITLEMENT_REQUIRED`, `CONFLICT`, `RATE_LIMITED`); clients
branch on `code`, never on `message`. HTTP status matches semantics
(400/401/403/404/409/422/429/5xx). No stack traces or internals in responses.

## Pagination

Cursor-based for feeds/lists that grow (community, attempts, dictionary):

```
GET /api/v1/courses?limit=20&cursor=<opaque>
→ { "data": [...], "nextCursor": "..." | null }
```

`limit` default 20, max 100. Offset pagination only for small admin tables in
the CMS, with `total` included.

## Versioning

- Breaking changes → new major path (`/api/v2`); additive fields are not
  breaking and ship within v1.
- Deprecated fields are marked in OpenAPI and removed only in a major bump,
  after mobile versions in the wild no longer depend on them.
- Clients send `X-App-Version` so the API can gate/observe old builds.
