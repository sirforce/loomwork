# 056: Complete audit logging and retention

Status: planned for 1.0 (December 2026)

## Problem

The audit log is nearly empty:
- The Admin UI writes entries only for API key and branding changes.
- The CMS API has no audit store. Its access-denied logging writes to a model the content schema doesn't have, and
  fails silently.
- Content changes from the Admin UI (through the proxy), scripts, the MCP server and the forms pipeline leave no
  trace.

## Goal

Every operation that changes something, plus every security-relevant event, is recorded once with who, what,
where, when and context. The record never includes content bodies or secrets. A retention setting can prune old
entries automatically.

## 1. API audit store (content database)

The model `AuditEvent`: `id`, `organizationId`, `timestamp`, and:
- **actor:** `actorType` (`api_key`, `user`, `system`, `mcp`), `actorId` (the key id), `actorLabel` (the key prefix
  or user email);
- **action:** `action` (for example `content.page.updated`), `outcome` (`success`, `denied` or `failure`);
- **resource:** `resourceType`, `resourceId`, `resourceName`;
- **request:** `method`, `path`, `status`, `requestId`, `ip`, `userAgent`;
- **detail:** `metadata` (Json: changed field names only, the version number, counts; never values of content,
  passwords or keys).

Indexes are on (`organizationId`, `timestamp`), (`organizationId`, `action`) and (`organizationId`,
`resourceType`, `resourceId`).

How events are captured:
- **Automatic:** an `onResponse` hook records every non-GET request under `/v2/` (plus GETs that export data).
  - A route table maps method and route pattern to an action and resource. Unmapped routes still get a generic
    `api.<method>` action with the route pattern, so nothing is missed.
  - A test fails when a mutating route has no mapping.
- **Actor:** an `X-Loomwork-Actor` header (the signed-in user's email, sent by the Admin UI proxy) is recorded
  only from requests authenticated with a write key, or from the internal provisioning secret. The MCP server
  sends `X-Loomwork-Actor: mcp`.
- **Denials:** every 401, 403 and 429 is recorded with outcome `denied`. This replaces the broken
  `logAccessDecision`.
- **Background work:** scheduled publishing, workflow transitions, form pipeline steps (also kept on the
  submission timeline), webhook deliveries that end up failing, imports and restores, and pruning record events
  with actor `system`.
- **Writes never block or fail a request:** events go through a small in-process buffer, written in batches, with
  errors logged.

Read: `GET /v2/admin/audit/` (write key) with filters (action prefix, actor, resource, outcome, date range, text)
and cursor pagination, plus `GET /v2/admin/audit/export.csv`.

## 2. Admin audit (admin database)

The existing `AuditLog` model and `audit()` service are kept, and every mutating Admin route uses them, enforced by
a test that scans `admin/src/app/api/**/route.ts` for POST, PUT, PATCH and DELETE handlers without an audit call.
Covered:
- **auth:** sign-in success and failure, sign-out, password change and reset, email verification, OAuth link;
- **people:** users, invitations, memberships and roles;
- **structure:** tenants, environments, provisioning;
- **keys:** API keys (create, rotate, extend, revoke, set);
- **settings:** branding, theme, retention;
- **data:** backups and restores, transfers;
- **super admin actions;**
- **exports of the audit log itself.**

The Admin's content proxy sends `X-Loomwork-Actor` so the API's events name the person.

## 3. Unified view

The Admin audit page shows one timeline per tenant, with an environment filter. It merges Admin entries with the
environment's API events (fetched from `GET /v2/admin/audit/`), marks each row's source (Admin or API), and has
filters by category, actor, outcome, resource and date, a detail drawer, and CSV and JSON export.

## 4. Retention and pruning

- **Setting:** a per-tenant `auditRetention`, one of `30d`, `60d`, `90d`, `180d`, `365d`, `730d` (2 years) or
  `forever`. The default is `forever`, so nothing is pruned until someone chooses otherwise. This replaces the
  earlier, unimplemented plan of a 90-day default.
- **Settings page:** Settings, Audit log.
  - A select with those options.
  - A permanent warning: "Pruning permanently deletes audit entries older than the selected period. Deleted
    entries cannot be recovered. Export the log first if you need to keep a record."
  - Choosing a shorter period opens a confirmation dialog showing how many entries would be deleted at the next
    run, and needs the tenant name to be typed.
  - Only owners and super admins can change it.
- **Sync:** the setting is pushed to the tenant's API organizations through the internal provisioning route
  (spec 049), so both stores prune alike.
- **Jobs:**
  - API: a daily BullMQ repeatable job in the worker deletes `AuditEvent` rows older than each organization's
    retention.
  - Admin: `pnpm --filter admin audit:prune` (run daily by a scheduled job; see `deploy/`) deletes `AuditLog`
    rows per tenant.
  - Each run records one `audit.pruned` event per tenant, with the count and cutoff date. That record is itself
    subject to retention.
- **Docs:** the developer guide (Operating, Security) and the CLAUDE.md "Audit Logging" section explain what is
  logged, what isn't, retention, and that pruned data is gone for good.

## Tests

- **API:** route coverage (every mutating route mapped), actor attribution rules (the header is ignored for read
  keys), denials recorded, no content values or secrets in metadata, batch writer failure tolerance, query
  filters, CSV export, the prune job per organization, and pruning logging itself.
- **Admin:** the route-coverage scan, auth event hooks, the retention setting (role checks, confirmation count,
  sync call), the prune script, and the unified view merging and filters.
