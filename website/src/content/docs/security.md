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

## People and roles

Give people the lowest role that lets them work, and use per-environment roles to keep Production read-only for most of the team. Form responses and orders are personal data, readable by every role in an environment. Passwords need at least 12 characters; two-factor sign-in is not available yet. A shared read-only demo login is safe only with the **demo visitor** flag. See [Team, roles and the demo visitor](/docs/team-roles/).

## Keys in your sites

- Write keys belong on servers and in CI secrets only.
- Read keys return published content only; `preview=1` (drafts) requires a write key. See [Preview mode](/docs/preview/).
- Give each site its own key and rotate keys with the [secondary key flow](/docs/environments-keys/#rotating-keys-without-downtime).

## Media is public

Media containers and buckets are publicly readable by design, so sites can use media URLs directly. Don't put private documents in the media library. Backups are stored in the database, not in the media bucket.

## Rate limits and headers

The API sets security headers and applies per-client rate limits, returning `429` when exceeded. Put the API and Admin UI behind HTTPS, and add your own WAF or edge rate limiting for public deployments.

## Audit log

Loomwork records every change and every security-relevant event once, with who, what, where and when, in **Settings → Audit Log** (Owners and Admins). Content bodies, field values, passwords, tokens, API keys, `Authorization` headers and query strings are never recorded. Every request answered `401`, `403` or `429` is recorded too, so you can spot probing and abuse. The API trusts the `X-Loomwork-Actor` header (which names the person behind an Admin UI change) only from write keys and the internal provisioning secret.

See [Audit log and retention](/docs/audit-log/) for what each entry holds, the filters, the CSV export and the API.

### Retention and pruning

Each tenant chooses how long entries are kept; **the default is forever**. Only owners and super admins can shorten it, and the daily prune jobs (the API worker's `audit-prune`, and `pnpm --filter admin audit:prune`, which you schedule) delete older entries permanently. Entries without a tenant follow `AUDIT_RETENTION_UNSCOPED`. See [Retention and pruning](/docs/audit-log/#retention-and-pruning).
