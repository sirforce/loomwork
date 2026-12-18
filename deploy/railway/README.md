# Loomwork on Railway

Railway templates are built in the Railway UI (a template is a saved project),
so this guide lists the services and variables to create. Once you have a
working project, **Publish as template** to get a one-click deploy button.

The concrete loomwork.link setup (website, CMS and demo sites on one install,
with Cloudflare in front) is the runbook [loomwork-link.md](loomwork-link.md).

```
gateway (public domain) ─▶ api (private: api.railway.internal:3800) ◀─ admin (public domain)
api, worker ─▶ Postgres (2 databases) ─▶ Redis ─▶ S3-compatible bucket (public read)
```

> **Private networking is IPv6.** Railway's private network has historically
> been IPv6-only. The Redis client resolves IPv4 and IPv6 (`family: 0`), so
> `REDIS_URL` on `redis.railway.internal` works, and the API listens on `::`
> below so the gateway and Admin UI can reach it.

## Services

Create a project, connect your fork of the repository, and add:

| Service | Source | Settings |
|---------|--------|----------|
| **Postgres** | Database → PostgreSQL | Creates `railway` DB; add a second database (see below) |
| **Redis** | Database → Redis | `maxmemory-policy noeviction` (`CONFIG SET` or custom start command) |
| **api** | GitHub repo | Variable `RAILWAY_DOCKERFILE_PATH=api/Dockerfile`; **no public domain** |
| **worker** | GitHub repo | `RAILWAY_DOCKERFILE_PATH=deploy/images/release.Dockerfile`; **Pre-deploy command** `loomwork-release migrate`; no domain |
| **admin** | GitHub repo | `RAILWAY_DOCKERFILE_PATH=admin/Dockerfile`; public domain, target port 3801 |
| **gateway** | GitHub repo, root directory `deploy/gateway` | Dockerfile `Dockerfile`; public domain, target port 8080 |

Railway builds the last stage of each Dockerfile, which is the `runtime`
target for `api/Dockerfile` and `admin/Dockerfile`. The worker uses the
release image because it needs both Prisma CLIs for its pre-deploy migration.

Second database: connect to Postgres (`railway connect Postgres`) and run
`CREATE DATABASE loomwork_admin;` (or let the first admin migration create it).

## Variables

Generate the five secrets once (`openssl rand -hex 32`, or `${{ secret(64) }}`
in a template) and store them as **shared variables** in the project (Project
Settings → Shared Variables): `PROVISIONING_SECRET`, `JWT_SECRET`,
`BETTER_AUTH_SECRET`, `KEY_ENCRYPTION_SECRET`, `COMMERCE_SECRET_KEY`. Reference
them per service with `${{shared.NAME}}` so each service gets only what it
needs. Never change `KEY_ENCRYPTION_SECRET` (stored API keys) or
`COMMERCE_SECRET_KEY` (stored payment provider credentials) after first use.

**api**

```
NODE_ENV=production
API_HOST=::
API_PORT=3800
DATABASE_URL=${{Postgres.DATABASE_URL}}
REDIS_URL=${{Redis.REDIS_URL}}
JWT_SECRET=${{shared.JWT_SECRET}}
PROVISIONING_SECRET=${{shared.PROVISIONING_SECRET}}
COMMERCE_SECRET_KEY=${{shared.COMMERCE_SECRET_KEY}}
CORS_ORIGINS=https://${{admin.RAILWAY_PUBLIC_DOMAIN}}
PREVIEW_BASE_URL=https://${{gateway.RAILWAY_PUBLIC_DOMAIN}}/preview
API_PUBLIC_URL=https://${{gateway.RAILWAY_PUBLIC_DOMAIN}}
ADMIN_PUBLIC_URL=https://${{admin.RAILWAY_PUBLIC_DOMAIN}}
TRUST_PROXY=2                 # Railway's edge + the gateway (3 with Cloudflare in front)
LEGACY_ADMIN_AUTH=false       # leave off; enables the legacy /v2/admin/auth login routes when true
METRICS_TOKEN=                # optional; when set, /metrics needs Authorization: Bearer <token>; when unset in production, /metrics returns 404
OUTBOUND_ALLOWED_HOSTS=       # only if the API must call private hosts (e.g. site containers on *.railway.internal)
WEBHOOK_ALLOWED_HOSTS=        # optional; the only hosts webhooks may call, e.g. .example.com when every site is under it
VISITOR_IP_TRUSTED_PROXIES=   # optional; see deploy/README.md (needs the sites to call the API over the private network)
COMMERCE_TEST_ONLY=false      # true refuses live payment keys (demos)
MCP_ENABLED=false             # true serves the MCP server at /mcp
STORAGE_DRIVER=s3
S3_ENDPOINT=...  S3_REGION=auto  S3_BUCKET=...  S3_PUBLIC_URL=...
# Also set S3_PUBLIC_URL (or AZURE_STORAGE_PUBLIC_URL) on the admin service: its image reads it at build time for the
# Content-Security-Policy, so the media library can show files from that host.
S3_ACCESS_KEY_ID=...  S3_SECRET_ACCESS_KEY=...
# Optional nightly content package backups (private bucket; off until set)
# BACKUP_S3_ENDPOINT=... BACKUP_S3_BUCKET=... BACKUP_S3_REGION=auto
# BACKUP_S3_ACCESS_KEY_ID=... BACKUP_S3_SECRET_ACCESS_KEY=... BACKUP_RETENTION_DAYS=30
```

**worker**: everything from api, plus

```
ADMIN_DATABASE_URL=<Postgres URL with /loomwork_admin instead of /railway>
BETTER_AUTH_SECRET=${{shared.BETTER_AUTH_SECRET}}
KEY_ENCRYPTION_SECRET=${{shared.KEY_ENCRYPTION_SECRET}}
CMS_API_URL=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:3800
NEXT_PUBLIC_APP_URL=https://${{admin.RAILWAY_PUBLIC_DOMAIN}}
BETTER_AUTH_URL=https://${{admin.RAILWAY_PUBLIC_DOMAIN}}
LOOMWORK_ADMIN_EMAIL=you@example.com
```

**admin**

```
NODE_ENV=production
PORT=3801
DATABASE_URL=<Postgres URL with /loomwork_admin>
CMS_API_URL=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:3800
NEXT_PUBLIC_APP_URL=https://${{admin.RAILWAY_PUBLIC_DOMAIN}}   # also used as a build arg
BETTER_AUTH_URL=https://${{admin.RAILWAY_PUBLIC_DOMAIN}}
BETTER_AUTH_SECRET=${{shared.BETTER_AUTH_SECRET}}
PROVISIONING_SECRET=${{shared.PROVISIONING_SECRET}}
KEY_ENCRYPTION_SECRET=${{shared.KEY_ENCRYPTION_SECRET}}
ADMIN_SIGNUP=invite           # invitation-only; set open only when anyone may register
# Email for password reset, verification and invitations (sender domain verified in Resend)
RESEND_API_KEY=
EMAIL_FROM=Loomwork <no-reply@your-verified-domain>
ENABLE_GOOGLE_AUTH=false
```

**gateway**

```
API_UPSTREAM=http://${{api.RAILWAY_PRIVATE_DOMAIN}}:3800
```

(Railway sets `PORT` for the gateway; Caddy listens on it.)

Railway passes service variables to Docker builds for `ARG`s the Dockerfile
declares, so `NEXT_PUBLIC_APP_URL` reaches the admin build. Redeploy the admin
service whenever its public domain changes.

## First run and upgrades

1. Deploy **worker** first (its pre-deploy command migrates both databases),
   then **api**, **admin** and **gateway**.
2. Create the first super admin: worker → **Shell** (or `railway ssh --service worker`)
   → `loomwork-release bootstrap` (prints the password once).
3. Upgrades: Railway redeploys services on push in parallel; for releases with
   migrations, deploy the worker first (turn off auto-deploy on api/admin or
   use "Wait for CI"/manual deploys).

Custom domains: add them to **admin** and **gateway** (Settings → Networking)
and update the URL variables.

## Operations

- Logs per service in the dashboard or `railway logs --service api`.
- Health checks: set `/health` on api (private, optional), `/login` on admin,
  `/_gateway/health` on gateway (Settings → Deploy → Healthcheck path).
- `/metrics` is blocked at the gateway; scrape the API over the private network.
- Backups: enable Railway's Postgres backups (volume snapshots) and see
  [../README.md#backups](../README.md#backups).

## Audit log pruning

The worker prunes API audit events on its own (spec 056). For Admin audit
entries, add one more service that runs once a day and exits:

| Service | Source | Settings |
|---------|--------|----------|
| **audit-prune** | GitHub repo | `RAILWAY_DOCKERFILE_PATH=deploy/images/release.Dockerfile`; **Custom start command** `sh -c 'cd /repo/admin && DATABASE_URL="$ADMIN_DATABASE_URL" node_modules/.bin/tsx scripts/audit-prune.ts'`; **Cron schedule** `45 3 * * *` (Settings → Deploy); no domain; restart policy **Never** |

Variables: `ADMIN_DATABASE_URL` (the `/loomwork_admin` URL, as on the worker)
and optionally `AUDIT_RETENTION_UNSCOPED`. Railway starts the
service on the schedule; the run's output (deleted counts per tenant) is in its
deploy logs. Tenants keep entries forever until an owner picks a shorter period,
and pruned entries cannot be recovered.

## Costs (rough, verify on Railway's pricing page)

Usage-based: four small always-on services plus Postgres and Redis typically
land around **$20-50/month** on the Hobby/Pro plans at low traffic, plus
object storage.

Not validated against Railway (UI-driven); the images it builds were built and
run locally.
