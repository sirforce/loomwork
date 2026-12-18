---
title: Audit log and retention
nav: Audit log
description: What Loomwork records about every change and security event, how to search and export it in the Admin UI or the API, and how long entries are kept.
updated: 2026-12-17
---

Loomwork records every change and every security-relevant event once: who did it, what, where, when and with what
outcome. It never records content bodies or secrets. Each tenant decides how long entries are kept; the default is
forever.

## Read the log in the Admin UI

Open **Settings → Audit Log** (Owners, Admins and super admins). It shows one timeline per tenant: the Admin UI's own
entries and the API events of each environment, each row marked **Admin** or **API**.

- **Filters:** environment, source (all, Admin, API), category, actor, outcome, resource type, dates and a text
  search.
- **Detail:** open a row for the full entry, including the request id and the entry's details.
- **Export:** CSV or JSON of the current filters, up to 10,000 rows. The export is itself recorded
  (`audit.exported`).

## What is recorded

| Where | Events |
|-------|--------|
| Admin UI | Sign-in (and failed sign-in), sign-up, sign-out, password change and reset, email verification, OAuth links; users, invitations, memberships and roles; tenants and environments; API keys (create, rotate, extend, revoke, set); branding, theme and retention settings; backups; super admin actions; emails that could not be sent; exports of the audit log itself |
| CMS API | Every write under `/v2/` (pages, posts, collection items, media, schemas, site settings, webhooks, redirects, workflow, scheduling, preview links, bulk operations, forms and submissions, orders, export, import, backups and restores), the public preview pages, downloads of exports and backups, and every request answered `401`, `403` (`access.denied`) or `429` (`access.rate_limited`) |
| Background work | Scheduled publishing, webhook deliveries that fail for good, form notification emails, imports and restores (counts), and pruning, recorded as the `system` actor |

Each entry has:

| Field | Values |
|---|---|
| Actor | `user` (id and email), `api_key` (id and prefix), `system`, `mcp` (the MCP server) or `anonymous` |
| Action | For example `content.page.updated`, `keys.token.revoked`, `people.invite.sent`, `auth.sign_in.failed` |
| Outcome | `success`, `failure` or `denied` |
| Resource | Type, id and name |
| Request | IP address, user agent and request id; for API events also the method, the path (never the query string) and the status |
| Details | Names of the fields that changed, version numbers and counts. Never values. |

API events are written after the response is sent, through a buffered writer, so the log never slows down or fails
a request.

### Who did it

Changes made in the Admin content editor go through the API with the environment's write key. The Admin UI names the
signed-in person in an `X-Loomwork-Actor` header (an email, or `mcp` from the MCP server), so the API records the
person, not just the key. The Admin UI signs the name with the secret it shares with the API
(`X-Loomwork-Actor-Signature`), and in production the API believes a named person only with a valid signature: a
write key that merely names someone is recorded as the key itself. The header is ignored on requests with a read key.

### What is never recorded

Content bodies and field values (only the names of the fields that changed), passwords, tokens, API keys,
`Authorization` headers, cookies and query strings. Both stores drop keys that look like secrets (password, secret,
token, API key, authorization, cookie, credential, signature, hash) and replace values that look like API keys or
bearer tokens with `[redacted]` before writing.

## Read the log from the API

The API's own events are available with a **write key** (or an Owner or Admin session):

```bash
curl -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  "$LOOMWORK_API_URL/v2/admin/audit/?action=content.page&outcome=success&limit=50"
```

| Parameter | Filters on |
|---|---|
| `action` | Action prefix: `content.page` matches `content.page.updated` and the rest |
| `actor` | Part of the actor's label (case-insensitive), or its exact id |
| `actor_type` | `user`, `api_key`, `system`, `mcp` or `anonymous` |
| `resource_type`, `resource_id` | The resource |
| `outcome` | `success`, `failure` or `denied` |
| `from`, `to` | Dates or date-times |
| `q` | Text in the action, actor, resource or path |
| `limit`, `cursor` | Page size (1 to 200) and the `meta.next_cursor` of the previous page |

```json
{
  "data": [{
    "id": "…", "timestamp": "2026-12-17T10:00:00.000Z",
    "actor": { "type": "user", "id": "…", "label": "sam@example.com" },
    "action": "content.page.updated", "outcome": "success",
    "resource": { "type": "page", "id": "…", "name": "about" },
    "request": { "method": "PATCH", "path": "/v2/pages/*/about/", "status": 202, "request_id": "…", "ip": "203.0.113.5", "user_agent": "…" },
    "metadata": { "fields": ["body", "title"] }
  }],
  "meta": { "count": 1, "next_cursor": null }
}
```

`GET /v2/admin/audit/export.csv` takes the same filters and returns `loomwork-audit-YYYY-MM-DD.csv` with the columns
`timestamp`, `actor_type`, `actor_id`, `actor_label`, `action`, `outcome`, `resource_type`, `resource_id`,
`resource_name`, `method`, `path`, `status`, `request_id`, `ip`, `user_agent` and `metadata`. Cells a spreadsheet
would run as a formula are prefixed with a single quote.

Admin UI entries are not in this API; read them in the Admin UI.

## Retention and pruning

Each tenant chooses how long entries are kept: 30, 60, 90 or 180 days, 1 year, 2 years, or forever. **The default is
forever**, so nothing is deleted until an owner chooses a period. Owners, Admins and super admins can see the
setting; only owners and super admins can change it. Shortening the period shows how many entries the next run will
delete and asks you to type the tenant name.

The setting applies to the Admin entries of the tenant and to the API events of each of its environments (the Admin
UI pushes it to each environment). Two daily jobs delete older entries:

- the API worker's `audit-prune` job (03:30 UTC), for API events;
- `pnpm --filter admin audit:prune`, for Admin entries. Schedule it daily yourself (see [Deploying](/docs/deploying/)).

Each run records one `audit.pruned` entry per tenant with the number deleted and the cutoff date; that entry is
itself subject to retention. Entries that belong to no tenant (for example failed sign-ins with an unknown email, or
super admin actions) are kept unless you set `AUDIT_RETENTION_UNSCOPED` (same values: `30d`, `60d`, `90d`, `180d`,
`365d`, `730d` or `forever`) on the API and the Admin UI.

> **Pruning permanently deletes audit entries older than the selected period. Deleted entries cannot be recovered.**
> Export the log first if you need to keep a record, for example for compliance.

Form submissions and test orders have their own retention, separate from the audit log (see
[Forms](/docs/forms/#retention)).

## Related

- [Team and roles](/docs/team-roles/): who can do what.
- [Security hardening](/docs/security/): secrets, private routes and how credentials are stored.
