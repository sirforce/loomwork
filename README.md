# Loomwork

**Weave your content. Ship it anywhere.**

Loomwork is an open-source, self-hosted headless CMS. One install serves many
organizations (tenants), each with Development, Staging and Production
environments, their own API keys and fully isolated content. Pages, blog posts,
collections and media are delivered over a REST API to any site or app.

- **CMS API** (`api/`): Fastify, PostgreSQL (Prisma), BullMQ jobs on Valkey
- **Admin UI** (`admin/`): Next.js, BetterAuth, shadcn/ui
- **Media storage**: Azure Blob (Azurite locally) or any S3-compatible service

Open source. The API and Admin UI are licensed under the [GNU AGPL-3.0](LICENSE); the client libraries, starter kits,
samples and deployment templates are [MIT](LICENSING.md), so the sites you build stay yours. A
[commercial license](COMMERCIAL.md) is available if the AGPL doesn't suit you. See [LICENSING.md](LICENSING.md).

## Quick start

You need Docker (with Compose v2). From the repository root:

```bash
docker compose up
```

The first run builds the images, starts PostgreSQL, Valkey, Azurite, the API,
the job worker and the Admin UI, applies migrations, and creates:

- a super admin account, and
- a **Demo** tenant with Development, Staging and Production environments,
  each provisioned in the API with working read and write keys.

When it is ready, the `bootstrap` service prints something like:

```
================================================================
  Loomwork is ready

  Admin UI:  http://localhost:3801
  Email:     admin@loomwork.local
  Password:  <generated>

  This password is shown once. Change it after signing in.
================================================================
```

Missed it? `docker compose logs bootstrap`. To start over from scratch:
`docker compose down -v` (this deletes all local data).

| Service | URL |
|---------|-----|
| Admin UI | http://localhost:3801 |
| CMS API | http://localhost:3800 (API reference at `/docs`) |
| Media (Azurite) | http://localhost:10000/devstoreaccount1/media |

### Configuration

Compose reads an optional `.env` file in the repository root (see
[`.env.example`](.env.example)). Common settings:

| Variable | Default | Purpose |
|----------|---------|---------|
| `BIND_ADDRESS` | `127.0.0.1` | Host side of every published port (API, Admin UI, databases, Valkey, Azurite). Ports published by Docker bypass host firewalls such as ufw |
| `API_PORT`, `ADMIN_PORT` | 3800, 3801 | Host ports for the API and Admin UI |
| `CONTENT_DB_PORT`, `ADMIN_DB_PORT`, `REDIS_PORT`, `AZURITE_BLOB_PORT` | 5480, 5481, 6380, 10000 | Host ports for the infrastructure |
| `LOOMWORK_ADMIN_EMAIL` | `admin@loomwork.local` | First super admin |
| `LOOMWORK_ADMIN_PASSWORD` | generated | Set your own (12+ characters) instead of a generated one |
| `LOOMWORK_DEMO_TENANT` | `true` | `false` skips the Demo tenant |
| `ADMIN_PUBLIC_URL` | `http://localhost:${ADMIN_PORT}` | URL the Admin UI is opened at (compiled into its image; rebuild after changing) |
| `ADMIN_SIGNUP` | `invite` | `open` allows anyone who can reach the Admin UI to register |

> **Local use only by default.** Published ports bind to `127.0.0.1`, and the
> compose file ships insecure default secrets with
> `ALLOW_INSECURE_DEFAULT_SECRETS=true` so a fresh clone starts (the apps log a
> warning). Before running it anywhere others can reach, set
> `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`,
> `JWT_SECRET`, `COMMERCE_SECRET_KEY` and the database passwords in `.env`
> (generate each with `openssl rand -hex 32`), set
> `ALLOW_INSECURE_DEFAULT_SECRETS=false`, and only then consider
> `BIND_ADDRESS=0.0.0.0`. Prefer a template under [`deploy/`](deploy/) for real
> deployments. See [SECURITY.md](SECURITY.md).

## Local development without Docker for the apps

Requires Node.js 20+ and pnpm 9. Docker still runs the databases, Valkey and Azurite.

```bash
pnpm install
docker compose -f docker/docker-compose.yml up -d    # Postgres x2, Valkey, Azurite

cp api/.env.example api/.env
cp admin/.env.example admin/.env.local
# set the same PROVISIONING_SECRET in both files (openssl rand -hex 32)

pnpm --filter api db:migrate:prod                     # content database (reads api/.env)
(cd admin && DATABASE_URL=postgresql://cms:cms_dev_password@localhost:5481/cms_admin \
  pnpm exec prisma migrate deploy --config prisma/prisma.config.ts)   # admin database

pnpm dev                                              # API on :3800, Admin UI on :3801
pnpm --filter api dev:worker                          # background jobs (another terminal)
pnpm --filter admin bootstrap                         # super admin + Demo tenant
```

Tests: `pnpm --filter api test` and `pnpm --filter admin test`.

## More

- [`brand/`](brand/): name, mark, palette and voice
- [`specs/`](specs/): implementation specifications (`specs/implemented/` for the finished ones) and the [open-source launch roadmap](specs/038-open-source-launch-roadmap.md)
- [`CHANGELOG.md`](CHANGELOG.md)

## Open in GitHub Codespaces

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/sirforce/loomwork?quickstart=1)

The [dev container](.devcontainer/) has Node 22 with pnpm, .NET 11 and 8, and Docker in Docker, and runs
`pnpm install` when it's created. Then run `docker compose up` (Admin UI on port 3801), or try a starter with
sample content (site on port 4100):

```bash
pnpm demo ember-and-oak                                   # API :3960, Admin UI :3961; writes .env.demo
cp starters/nextjs/.env.example starters/nextjs/.env.local
# copy LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN from .env.demo into starters/nextjs/.env.local
pnpm starters:nextjs
```

It also works locally with VS Code's Dev Containers extension.

## Start a site and generate types

```bash
npx create-loomwork-site my-site --framework nextjs --sample ember-and-oak   # or run it with no flags to be asked
npx @loomwork-cms/cli codegen                  # loomwork.d.ts from your content model (--lang csharp for C# records)
```

From this repository: `pnpm create-site <dir> --framework astro` and `pnpm codegen --input samples/relay/content/schema.json --out -`.
See [packages/create-loomwork-site](packages/create-loomwork-site/) and [packages/cli](packages/cli/).
