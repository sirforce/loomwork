# 049 - Environment Provisioning and Content Isolation

Part of the [open source launch roadmap](../038-open-source-launch-roadmap.md), phase 1.

## Problem

The Admin UI and the CMS API have separate databases. Content in the API is
scoped by **organization**, and an API token belongs to one organization. But:

- Environments created in the Admin UI never get an organization in the API.
- API keys created in the Admin UI are random strings, of which the Admin UI stores
  only a hash. They are never registered with the API, so they don't work there.
- The Admin UI's `/api/cms` proxy therefore sends two hard-coded demo tokens.
  **Every tenant and environment reads and writes the same content.**

## Goal

Each environment (tenant × environment) is its own content space in the API,
with its own working read and write keys, and the Admin UI uses those keys.

## Design

### API: internal provisioning routes

`/v2/internal/*`, authenticated with a shared secret (`PROVISIONING_SECRET`,
sent as `Authorization: Bearer <secret>`); disabled when the secret is unset.

| Route | Purpose |
|-------|---------|
| `PUT /v2/internal/organizations/:externalId` | Create or update the organization for an environment (`externalId` = Admin environment id); body `{ name, slug }` |
| `POST /v2/internal/organizations/:externalId/tokens` | Register a token: body `{ token, type: READ\|WRITE, name }`; the API stores only the hash |
| `DELETE /v2/internal/organizations/:externalId/tokens/:hash` | Revoke a token by its SHA-256 hash (the Admin UI stores the same hash) |

The API's `Organization` gains a unique, nullable `externalId`.

### Admin UI

- `src/lib/secret-box.ts`: AES-256-GCM encryption with a key derived from
  `KEY_ENCRYPTION_SECRET` (required in production; development falls back to a
  fixed key with a warning).
- `ApiKey.keyEncrypted` (nullable): the encrypted plaintext key.
- `src/lib/cms-provisioning.ts`: calls the internal routes.
- Creating an environment provisions its organization and creates and registers a
  read and a write key. Creating, rotating or deleting a key registers or revokes
  it in the API.
- The `/api/cms` proxy decrypts the active environment's key; the demo tokens are removed.
- `pnpm --filter admin provision:backfill` provisions environments that predate this change.

### Local and Docker defaults

Docker Compose and `.env.example` set matching `PROVISIONING_SECRET` values for
the API and Admin UI, and set `KEY_ENCRYPTION_SECRET` for the Admin UI.

## Tests

- API: internal routes (auth, idempotent organization upsert, token register and revoke, tokens work on content routes)
- Admin: secret-box round trip and tamper detection; provisioning client; environment creation
  provisions and registers keys; proxy uses the decrypted key for the active environment
- End to end: two environments, content created in one is not visible in the other

## Acceptance

- [x] Content created in one environment is invisible in every other environment (verified in the browser: Development vs QA vs Production)
- [x] Keys shown in the Admin UI work directly against the API
- [x] No hard-coded tokens remain in the Admin UI
