# Security Policy

## Reporting a vulnerability

Please report security problems privately, not in public issues. Use GitHub's
**"Report a vulnerability"** (Security → Advisories) on the repository, so the report reaches the maintainers.

Include what you found, how to reproduce it, and the impact you expect. We aim to acknowledge reports within
3 working days and to agree a disclosure timeline with you.

## Supported versions

Loomwork is pre-1.0. Security fixes go into the latest release only.

## Hardening notes for deployments

- Set strong, unique values for `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET` and
  `JWT_SECRET`. Never use the development defaults in production.
- `KEY_ENCRYPTION_SECRET` protects stored API keys; rotating it makes existing stored keys unreadable.
- Keep the API's `/v2/internal/*` routes reachable only from the Admin UI (private network), even though they
  require the shared secret.
- Media containers and buckets are publicly readable by design; backups are stored in the database, not there.
