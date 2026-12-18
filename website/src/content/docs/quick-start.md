---
title: Quick start
description: Run the CMS API, job worker, Admin UI, PostgreSQL, Valkey and local media storage with one command, then fetch your first content.
updated: 2026-12-18
---

## Run everything with Docker

You need Docker with Compose v2. Clone the repository and start it:

```bash
git clone https://github.com/sirforce/loomwork.git
cd loomwork
docker compose up
```

The first run builds the images, then starts PostgreSQL (two databases: content and admin), Valkey, Azurite (local Azure Blob storage for media), the CMS API, the job worker and the Admin UI. It applies migrations and creates:

- a **super admin** account, and
- a **Demo** tenant with Development, Staging and Production environments, each with working read and write API keys.

When it's ready, the `bootstrap` service prints the sign-in details once:

```text
================================================================
  Loomwork is ready

  Admin UI:  http://localhost:3801
  Email:     admin@loomwork.local
  Password:  <generated>

  This password is shown once. Change it after signing in.
================================================================
```

Missed it? Run `docker compose logs bootstrap`.

| Service | URL |
|---------|-----|
| Admin UI | `http://localhost:3801` |
| CMS API | `http://localhost:3800` (interactive API reference at `/docs`) |
| Media (Azurite) | `http://localhost:10000/devstoreaccount1/media` |

To stop, press Ctrl+C or run `docker compose down`. To start over with empty databases, run `docker compose down -v` (this deletes all local data).

## Fetch your first content

Sign in to the Admin UI and open **Settings → API Keys** for the Demo tenant's Development environment. Choose
**Create key**, give it a name, pick **Read**, and copy the key from the dialog: a key's value is shown once, when it is
created (the keys already listed are the ones the Admin UI itself uses, and only show their first characters). Keys
look like `cms_read_` followed by 32 hexadecimal characters.

A fresh install has no content yet, so lists come back empty. To have something to fetch, open **Settings → Samples**
and import one of the sample sites (Ember & Oak, for example): it brings pages, posts, collections and media.

```bash
export LOOMWORK_API_URL=http://localhost:3800
export LOOMWORK_READ_TOKEN=cms_read_...

curl "$LOOMWORK_API_URL/v2/posts/?page_size=5" \
  -H "Authorization: Bearer $LOOMWORK_READ_TOKEN"
```

Every list response has the same shape:

```json
{
  "meta": { "count": 2, "previous_page": null, "next_page": null },
  "data": [ { "slug": "hello-world", "title": "Hello world", "...": "..." } ]
}
```

Next, read [Concepts](/docs/concepts/) and the [Delivery API](/docs/delivery-api/).

## Configuration

Compose reads an optional `.env` file in the repository root (see `.env.example`). Common settings:

| Variable | Default | Purpose |
|----------|---------|---------|
| `API_PORT`, `ADMIN_PORT` | `3800`, `3801` | Host ports for the API and Admin UI |
| `CONTENT_DB_PORT`, `ADMIN_DB_PORT`, `REDIS_PORT`, `AZURITE_BLOB_PORT` | `5480`, `5481`, `6380`, `10000` | Host ports for the infrastructure |
| `LOOMWORK_ADMIN_EMAIL` | `admin@loomwork.local` | First super admin |
| `LOOMWORK_ADMIN_PASSWORD` | generated | Your own password (12 or more characters) instead of a generated one |
| `LOOMWORK_DEMO_TENANT` | `true` | `false` skips the Demo tenant |
| `ADMIN_PUBLIC_URL` | `http://localhost:${ADMIN_PORT}` | URL the Admin UI is opened at. It's compiled into the Admin image, so rebuild after changing it |

> **Local use only by default.** The compose file ships insecure, clearly labelled default secrets so a fresh clone works. Before running it anywhere other people can reach, set `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`, `JWT_SECRET` and the database passwords in `.env`. Generate each with `openssl rand -hex 32`. See [Security hardening](/docs/security/).

## Local development without Docker for the apps

To work on Loomwork itself, run the API and Admin UI with Node.js and keep only the infrastructure in Docker. You need Node.js 20 or later and pnpm 9.

```bash
pnpm install
docker compose -f docker/docker-compose.core.yml up -d   # Postgres x2, Valkey, Azurite

cp api/.env.example api/.env
cp admin/.env.example admin/.env.local
# Set the same PROVISIONING_SECRET in both files (openssl rand -hex 32)

pnpm --filter api db:migrate:prod                        # content database
(cd admin && DATABASE_URL=postgresql://cms:cms_dev_password@localhost:5481/cms_admin \
  pnpm exec prisma migrate deploy --config prisma/prisma.config.ts)   # admin database

pnpm dev                                                 # API on :3800, Admin UI on :3801
pnpm --filter api dev:worker                             # background jobs, in another terminal
pnpm --filter admin bootstrap                            # super admin and Demo tenant
```

Run the tests with `pnpm --filter api test` and `pnpm --filter admin test`. [Contributing](/docs/contributing/) lists every check that runs on a pull request.
