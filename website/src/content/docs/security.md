---
title: Security hardening
description: Secrets to set, routes to keep private, how keys and passwords are stored, what the audit log records and keeps, and how to report a vulnerability.
updated: 2026-12-19
---

## Report a vulnerability

Report security problems privately, not in public issues. Use GitHub's **Report a vulnerability** form (Security → Advisories) on the [repository](https://github.com/sirforce/loomwork/security/advisories/new). Include what you found, how to reproduce it and the impact you expect. The maintainers aim to acknowledge reports within 3 working days and agree a disclosure timeline with you.

Loomwork is pre-1.0. Security fixes go into the latest release only.

## Before you expose an installation

- **Set every secret.** `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`, `JWT_SECRET`, `COMMERCE_SECRET_KEY` (when you use commerce) and the database passwords must be strong and unique. Never use the development defaults from `docker-compose.yml` in production unless you deliberately set `ALLOW_INSECURE_DEFAULT_SECRETS=true` (local one-command runs only). Generate each with `openssl rand -hex 32`. In production (`NODE_ENV=production`) the API and Admin UI refuse to start when a secret is missing or equals a known built-in default.
- **Protect `KEY_ENCRYPTION_SECRET`.** It encrypts the stored copies of API keys in the admin database. Changing it makes existing stored keys unreadable to the Admin UI, so plan a key re-issue if you ever rotate it.
- **Keep `/v2/internal/*` private.** These provisioning routes are for the Admin UI only. Even though they require the shared secret, make them reachable only from the Admin UI, on a private network.
- **Don't publish infrastructure ports.** PostgreSQL, Valkey and storage emulators should not be reachable from the internet. The root `docker compose up` file binds published ports to `127.0.0.1` by default.
- **Sign-in.** Super admins set up two-factor sign-in at their first sign-in; require it for your tenants under **Settings → Team**. Put a captcha on the sign-in pages with `AUTH_CAPTCHA_PROVIDER`, `AUTH_CAPTCHA_SITE_KEY` and `AUTH_CAPTCHA_SECRET_KEY`. Never set `REQUIRE_SUPER_ADMIN_TWO_FACTOR=false` or `AUTH_RATE_LIMITS=off` outside a local install (both are ignored unless `ALLOW_INSECURE_DEFAULT_SECRETS=true`).
- **Restrict `/metrics`.** Set `METRICS_TOKEN` on the API so `/metrics` requires `Authorization: Bearer <token>`. In production with no token set, `/metrics` returns 404.
- **Set `CORS_ORIGINS`** to the origins that genuinely call the API from a browser.
- **Outbound fetches.** Media-from-URL, webhooks, HTTP gates and form pipeline webhooks go through one guard that refuses private addresses in production. Set `OUTBOUND_ALLOWED_HOSTS` (comma-separated hostnames, `.suffix` patterns or CIDRs) when the API must call private hosts (for example site containers on a compose network).

## Settings introduced for hardening

| Setting | Where | Default | Notes |
|---------|-------|---------|-------|
| `LEGACY_ADMIN_AUTH` | API | `false` | When true, enables legacy `/v2/admin/auth` login and JWT acceptance. Register is removed. |
| `ALLOW_INSECURE_DEFAULT_SECRETS` | API, Admin | unset / false | In production, allows start with missing or default secrets and logs a loud warning. Root compose sets it for local runs. |
| `ADMIN_SIGNUP` | Admin | `invite` | `invite` or `open`. Invite mode requires a valid invite for new accounts. |
| `METRICS_TOKEN` | API | unset | When set, `/metrics` needs Bearer auth. Production with no token: 404. |
| `OUTBOUND_ALLOWED_HOSTS` | API | empty | Exempt hosts / suffixes / CIDRs from the private-address refusal on outbound HTTP. |
| `WEBHOOK_ALLOWED_HOSTS` | API | empty | When set, the only hosts webhooks may call (host names and `.suffix` patterns). Webhook URLs must be https in production. |
| `HOOKS_DIR`, `HOOKS_ENABLED` | API, worker | unset | Folder of [code hooks](/docs/hooks/#code-hooks) and the files in it to load. A listed file that cannot be loaded stops startup. Hooks run with no environment variables, in their own threads; install only code you trust. |
| `HOOKS_TIMEOUT_MS` | API, worker | `2000` | Default timeout of a code hook, at most `10000`. |
| `VISITOR_IP_TRUSTED_PROXIES` | API | empty | Callers allowed to send `X-Loomwork-Visitor-IP`: addresses, CIDRs or `private`. Empty means any caller with a key. |
| `RATE_LIMIT_STORE` | API | `redis` in production | `redis` shares rate-limit counts between API replicas; `memory` keeps them per process. |
| `FORM_UPLOAD_GRACE_HOURS` | API, worker | `24` | How long a file uploaded with a form is kept when no response or draft uses it (at least 1). After that the daily sweep removes it. |
| `MEDIA_INLINE_PDF` | API | off | PDFs are downloads by default, like every file that is not an image, video or audio. `true` lets browsers show them (menus, brochures); use it only when the media host shares nothing with the Admin UI. |
| `X-Loomwork-Visitor-IP` | Site → API | (header) | Sites send one visitor IP on form and commerce calls. Derive it from the connection remote address or the right-most `X-Forwarded-For` after `LOOMWORK_TRUSTED_PROXY_HOPS` (default `1`). Honour `CF-Connecting-IP` only when `LOOMWORK_TRUST_CF_CONNECTING_IP=true` (default off). |
| Rich-text sanitization | Starters, website | on | CMS HTML is sanitized at render time; `javascript:` and unsafe schemes are blocked in links. |
| Security headers | Starters, website | on | At least `nosniff`, Referrer-Policy, Permissions-Policy, HSTS in production, and a CSP with `base-uri 'self'`, `object-src 'none'`, `form-action 'self'`, `frame-ancestors 'self'`. |

Nightly backups go to a private object-storage bucket when configured; they are not stored in the database.

## How credentials are stored

| What | How |
|------|-----|
| API keys (in the API) | SHA-256 hash only |
| API keys (in the Admin UI) | AES-256-GCM encrypted, with tamper detection |
| User passwords | Hashed by the authentication library; 12 characters minimum |
| Two-factor secrets | Encrypted with the auth secret |
| Backup codes, used authenticator codes | Keyed hashes only (HMAC-SHA-256 with the auth secret); never readable back |
| Sign-in link tokens | SHA-256 hash only (32 random characters, valid 15 minutes, once) |
| Webhook payloads | Signed with HMAC-SHA256 and a timestamp (see [Webhooks](/docs/webhooks/)) |

## People and roles

Give people the lowest role that lets them work, and use per-environment roles to keep Production read-only for most of the team. Form responses and orders are personal data, readable by every role in an environment. Passwords need at least 12 characters. Two-factor sign-in (an authenticator app and backup codes) can be turned on by anyone, required for a tenant by its owner, and is always required for super admins. A shared read-only demo login is safe only with the **demo visitor** flag. See [Team, roles and the demo visitor](/docs/team-roles/).

## Keys in your sites

- Write keys belong on servers and in CI secrets only.
- Read keys return published content only; `preview=1` (drafts) requires a write key. See [Preview mode](/docs/preview/).
- Give each site its own key and rotate keys with the [secondary key flow](/docs/environments-keys/#rotating-keys-without-downtime).

## Media is public

Media containers and buckets are publicly readable by design, so sites can use media URLs directly. Don't put private documents in the media library. This holds for [members-only content](/docs/members-only-content/) too: restricting a page does not restrict its images or files. Backups are stored in the database, not in the media bucket.

### Files from forms on the media host

Files that respondents upload with a form are in the same storage as media, under `<environment>/form-uploads/`, at
addresses that cannot be guessed but are not private. People read them through the API (the Admin UI's download),
which sends every protective header. The storage itself keeps two things with each file and sends them back:
`Content-Disposition: attachment`, so a browser saves the file and never shows it, and
`Cache-Control: private, no-store`. It cannot send the other two. Add them where the media host is served (a CDN
rule, a reverse proxy, a response-header policy of the storage's front end), for every path that contains
`/form-uploads/`:

```
X-Content-Type-Options: nosniff
Content-Security-Policy: default-src 'none'; sandbox
```

Where the storage offers it, a separate private bucket for form uploads is the stronger choice: nothing is then
readable by address at all. Loomwork does not do this yet; files uploaded with forms and the media library share one
bucket. Files nothing uses, and files past the environment's retention, are removed by a daily job: see
[Forms](/docs/forms/#what-happens-to-a-file).

## Rate limits and headers

The API sets security headers and applies a global per-IP rate limit (and a second, larger per-form or per-site-key bucket that does not depend on the visitor IP), returning `429` when exceeded. Correct visitor IPs depend on sites sending `X-Loomwork-Visitor-IP` as above, and on `TRUST_PROXY` when the API sits behind a reverse proxy. Put the API and Admin UI behind HTTPS, and add your own WAF or edge rate limiting for public deployments.

## Audit log

Loomwork records every change and every security-relevant event once, with who, what, where and when, in **Settings → Audit Log** (Owners and Admins). Content bodies, field values, passwords, tokens, API keys, `Authorization` headers and query strings are never recorded. Every request answered `401`, `403` or `429` is recorded too, so you can spot probing and abuse. The API trusts the `X-Loomwork-Actor` header (which names the person behind an Admin UI change) only from write keys and the internal provisioning secret.

See [Audit log and retention](/docs/audit-log/) for what each entry holds, the filters, the CSV export and the API.

### Retention and pruning

Each tenant chooses how long entries are kept; **the default is forever**. Only owners and super admins can shorten it, and the daily prune jobs (the API worker's `audit-prune`, and `pnpm --filter admin audit:prune`, which you schedule) delete older entries permanently. Entries without a tenant follow `AUDIT_RETENTION_UNSCOPED`. See [Retention and pruning](/docs/audit-log/#retention-and-pruning).
