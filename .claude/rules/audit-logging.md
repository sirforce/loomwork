---
paths:
  - "api/src/shared/audit/**"
  - "api/src/modules/audit/**"
  - "api/src/jobs/audit-prune/**"
  - "api/src/modules/**/*.routes.ts"
  - "admin/src/lib/audit/**"
  - "admin/src/app/api/**"
---

# Audit Logging

Every operation that changes something, and every security-relevant event, is recorded once (spec 056). There are two
stores; the Admin UI shows them as one timeline per tenant (**Settings → Audit Log**), each row marked Admin or API.

### What's Logged
- **Who**: user (id + email), API key (id + prefix), `system` (jobs) or `mcp`
- **What**: action (e.g. `content.page.updated`, `people.member.removed`, `auth.sign_in.failed`) and outcome
  (`success`, `failure`, `denied`)
- **Where**: tenant/environment (Admin) or organization (API), resource type, id and name
- **When**: timestamp (UTC)
- **Context**: IP address, user agent, request id; for API events also method, path (no query string) and status
- **Detail** (`metadata`): changed field names, version numbers, counts. Never values.

### What's NOT Logged
- Content bodies or field values (only field names)
- Passwords, tokens, API keys, `Authorization` headers, query strings (`auth_token`); both stores sanitize metadata
  on write and drop secret-looking keys and values

### API (content DB, `AuditEvent`)
- `api/src/shared/audit/`: an `onResponse` hook records every non-GET request under `/v2/` and `/preview/`, export
  GETs, and every 401/403/429 (`access.denied`, `access.rate_limited`). Writes go through a buffered batch writer
  and never block or fail a request.
- Action map: `api/src/shared/audit/route-map.ts` (`AUDIT_ROUTES`). A test fails when a mutating route has no entry;
  unmapped routes still get `api.<method>` with the route pattern. **Add an entry when you add a route.**
- `X-Loomwork-Actor` (an email, or `mcp`) names who is acting. In production a person is believed only when the
  name is signed with `PROVISIONING_SECRET` (`X-Loomwork-Actor-Signature`; the Admin UI's `actorHeaders()` adds it,
  `api/src/shared/audit/actor-signature.ts` checks it) or the request used the provisioning secret itself. A write
  key that only names someone is recorded as the key. Read keys' headers are ignored.
- Background work records `system` events via `recordAuditEvent()`: scheduled publishing, failed webhook deliveries
  (last attempt), form notifications, imports/restores (counts), pruning.
- Read: `GET /v2/admin/audit/` (write key; filters `action` prefix, `actor`, `actor_type`, `resource_type`,
  `resource_id`, `outcome`, `from`, `to`, `q`; cursor pagination) and `GET /v2/admin/audit/export.csv`.

### Admin (admin DB, `AuditLog`)
- `recordAudit()` from `@/lib/audit` in every POST/PUT/PATCH/DELETE route handler; `tests/unit/audit/route-coverage.test.ts`
  scans `src/app/api/**/route.ts` and fails on a handler without one. **Call it when you add a route.**
- BetterAuth hooks (`src/lib/auth.ts`, mapping in `src/lib/audit/auth-events.ts`): sign-in success/failure, sign-up,
  sign-out, password change/reset, email verification, OAuth link/unlink, session revocation.
- Exports of the audit log are themselves recorded (`audit.exported`).

### Retention
- Per tenant (`Tenant.auditRetention`): `30d`, `60d`, `90d`, `180d`, `365d`, `730d` (2 years) or `forever`.
  **Default `forever`**: nothing is pruned until someone chooses a period.
- Only owners and super admins can change it; shortening asks for the tenant name and shows how many entries the
  next run deletes. The setting is pushed to each environment's API organization (`Organization.auditRetention`)
  through `PUT /v2/internal/organizations/:externalId/audit-retention`.
- Jobs: the API worker's daily BullMQ `audit-prune` job (03:30 UTC) and `pnpm --filter admin audit:prune` (run daily
  by a scheduled job; see `deploy/`). Each run records one `audit.pruned` event per tenant/organization with the
  count and cutoff; that record is itself subject to retention.
- Entries without a tenant/organization (failed sign-ins, super admin actions, denials before a key is known) follow
  `AUDIT_RETENTION_UNSCOPED` (same values; unset = forever) in each app.
- **Pruned entries are deleted permanently and cannot be recovered.** Export first if you need a record.
