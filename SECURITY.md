# Security Policy

## Reporting a vulnerability

Please report security problems privately, not in public issues.

**Email:** [info@loomwork.link](mailto:info@loomwork.link) with a subject that starts with
`[security]`. This is the working contact today.

**GitHub private vulnerability reporting** (Security → Advisories → Report a vulnerability) will also work once
it is enabled on the public repository; use email until then.

Include what you found, how to reproduce it, and the impact you expect. We aim to acknowledge reports within
3 working days and to agree a disclosure timeline with you.

## Supported versions

Loomwork is pre-1.0. Security fixes go into the latest release only.

## Hardening notes for deployments

- Set strong, unique values for `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`,
  `JWT_SECRET` and `COMMERCE_SECRET_KEY`. Never use the development defaults in production. In production mode
  (`NODE_ENV=production`) the API and the Admin UI refuse to start when a secret is missing or equals a known
  built-in default, unless `ALLOW_INSECURE_DEFAULT_SECRETS=true` (local compose only; it logs a loud warning).
- `KEY_ENCRYPTION_SECRET` protects stored API keys; rotating it makes existing stored keys unreadable.
  `COMMERCE_SECRET_KEY` does the same for payment provider credentials.
- Keep the API's `/v2/internal/*` routes reachable only from the Admin UI (private network), even though they
  require the shared secret. Set `METRICS_TOKEN` and scrape `/metrics` with `Authorization: Bearer <token>`, or
  leave it unset in production so `/metrics` returns 404.
- Media containers and buckets are publicly readable by design. On-demand CMS backups (content export packages)
  are stored in the content database; the optional nightly job uploads the same kind of package to a private
  S3-compatible bucket when `BACKUP_S3_*` is set. Neither is encrypted by Loomwork; protect the database and the
  backup bucket.
- Admin UI sign-up is invitation-only by default (`ADMIN_SIGNUP=invite`). Set `ADMIN_SIGNUP=open` only when you
  intend anyone who can reach the Admin UI to create an account.
- The API refuses webhook and media-from-URL requests to private addresses in production. Set
  `OUTBOUND_ALLOWED_HOSTS` (comma-separated host names, `.suffix` patterns or CIDR ranges) when the API must
  reach sites on a private network.
- Webhooks must use https in production. Set `WEBHOOK_ALLOWED_HOSTS` to limit which hosts webhooks may call: a
  write key can register a webhook, so without the list the API calls any public address a key holder names.
- Set `VISITOR_IP_TRUSTED_PROXIES` to your site servers (or `private`) so only they can tell the API a visitor's
  address. Unset, any caller with an API key can, and so can pick the address its requests are limited by.
- Rate limits are counted in Redis in production. Set `TRUST_PROXY` to the number of proxies in front of the API;
  `TRUST_PROXY=true` is refused in production.
