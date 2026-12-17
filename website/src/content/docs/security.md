---
title: Security hardening
description: Secrets to set, routes to keep private, how keys and passwords are stored, what the audit log records and keeps, and how to report a vulnerability.
updated: 2026-12-17
---

## Report a vulnerability

Report security problems privately, not in public issues. Use GitHub's **Report a vulnerability** form (Security → Advisories) on the [repository](https://github.com/sirforce/loomwork/security/advisories/new). Include what you found, how to reproduce it and the impact you expect. The maintainers aim to acknowledge reports within 3 working days and agree a disclosure timeline with you.

Loomwork is pre-1.0. Security fixes go into the latest release only.

## Before you expose an installation

- **Set every secret.** `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`, `JWT_SECRET` and the database passwords must be strong and unique. Never use the development defaults from `docker-compose.yml` in production. Generate each with `openssl rand -hex 32`.
- **Protect `KEY_ENCRYPTION_SECRET`.** It encrypts the stored copies of API keys in the admin database. Changing it makes existing stored keys unreadable to the Admin UI, so plan a key re-issue if you ever rotate it.
- **Keep `/v2/internal/*` private.** These provisioning routes are for the Admin UI only. Even though they require the shared secret, make them reachable only from the Admin UI, on a private network.
- **Don't publish infrastructure ports.** PostgreSQL, Valkey and storage emulators should not be reachable from the internet.
- **Restrict `/metrics`** to your monitoring network.
- **Set `CORS_ORIGINS`** to the origins that genuinely call the API from a browser.

## How credentials are stored

| What | How |
|------|-----|
| API keys (in the API) | SHA-256 hash only |
| API keys (in the Admin UI) | AES-256-GCM encrypted, with tamper detection |
| User passwords | Hashed by the authentication library; 12 characters minimum |
| Webhook payloads | Signed with HMAC-SHA256 and a timestamp (see [Webhooks](/docs/webhooks/)) |

## Keys in your sites

- Write keys belong on servers and in CI secrets only.
- Read keys return published content only; `preview=1` (drafts) requires a write key. See [Preview mode](/docs/preview/).
- Give each site its own key and rotate keys with the [secondary key flow](/docs/environments-keys/#rotating-keys-without-downtime).

## Media is public

Media containers and buckets are publicly readable by design, so sites can use media URLs directly. Don't put private documents in the media library. Backups are stored in the database, not in the media bucket.

## Rate limits and headers

The API sets security headers and applies per-client rate limits, returning `429` when exceeded. Put the API and Admin UI behind HTTPS, and add your own WAF or edge rate limiting for public deployments.

## Audit log

Loomwork records every change and every security-relevant event once, with who, what, where and when. Open **Settings → Audit Log** in the Admin UI to see one timeline per tenant: Admin entries and the API events of each environment, each row marked **Admin** or **API**, with filters (environment, source, category, actor, outcome, resource, dates, text), a detail view, and CSV or JSON export.

### What is recorded

| Where | Events |
|-------|--------|
| Admin UI | Sign-in (and failed sign-in), sign-up, sign-out, password change and reset, email verification, OAuth links; users, invitations, memberships and roles; tenants and environments; API keys (create, rotate, extend, revoke, set); branding, theme and retention settings; backups; super admin actions; exports of the audit log itself |
| CMS API | Every write under `/v2/` (pages, posts, collection items, media, schemas, webhooks, redirects, workflow, scheduling, preview links, bulk operations, form submissions, export, import, backups and restores), downloads of exports and backups, and every request answered `401`, `403` or `429` |
| Background work | Scheduled publishing, webhook deliveries that fail for good, form notification emails, and pruning, recorded as the `system` actor |

Each entry has the actor (user and email, API key id and prefix, `system`, or `mcp` for the MCP server), the action (for example `content.page.updated`), the outcome (`success`, `failure` or `denied`), the resource, the IP address, user agent and request id, and for API events the method, path and status.

Changes made in the Admin content editor go through the API with the environment's write key; the Admin names the signed-in person in an `X-Loomwork-Actor` header, so the API records the person, not just the key. The API trusts that header only from write keys and the internal provisioning secret.

### What is never recorded

Content bodies and field values (only the names of the fields that changed), passwords, tokens, API keys, `Authorization` headers and query strings. Both stores remove secret-looking keys and values from entry details before writing them.

### Retention and pruning

Each tenant chooses how long entries are kept: 30, 60, 90 or 180 days, 1 year, 2 years, or forever. **The default is forever**, so nothing is deleted until an owner chooses a period. Only tenant owners and super admins can change it. Shortening the period shows how many entries the next run will delete and asks you to type the tenant name.

The setting applies to the Admin entries of the tenant and to the API events of each of its environments. Two daily jobs delete older entries:

- the API worker's `audit-prune` job (03:30 UTC), for API events;
- `pnpm --filter admin audit:prune`, for Admin entries; schedule it daily (see [Deploying](/docs/deploying/)).

Each run records one `audit.pruned` entry per tenant with the number deleted and the cutoff date; that entry is itself subject to retention. Entries that belong to no tenant (for example failed sign-ins with an unknown email) are kept unless you set `AUDIT_RETENTION_UNSCOPED` (same values) for the API and the Admin UI.

> **Pruning permanently deletes audit entries older than the selected period. Deleted entries cannot be recovered.** Export the log first if you need to keep a record, for example for compliance.
