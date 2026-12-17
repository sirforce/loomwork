# Loomwork on Fly.io

Four Fly apps, connected over Fly's private network (6PN):

| App | Config | Public? | Notes |
|-----|--------|---------|-------|
| `loomwork-gateway` | `gateway.fly.toml` | yes | Caddy ([`../gateway`](../gateway)); 404 for `/v2/internal/*` and `/metrics` |
| `loomwork-admin` | `admin.fly.toml` | yes | Admin UI; calls the API at `http://loomwork-api.internal:3800` |
| `loomwork-api` | `api.fly.toml` | no | No `[http_service]`, no public IPs; listens on `::` for 6PN |
| `loomwork-worker` | `worker.fly.toml` | no | Built from [`../images/release.Dockerfile`](../images/release.Dockerfile); its `release_command` migrates both databases |

Plus PostgreSQL, a Redis-compatible store and Tigris (S3-compatible) for media.

> **Blocker: Redis over IPv6.** Fly's private network is IPv6-only, and the
> API's Redis client (ioredis) resolves IPv4 only by default and the app does
> not pass a `family` option yet. Until the app supports it (see
> [../README.md#app-changes-that-would-help](../README.md#app-changes-that-would-help)),
> use a Redis-compatible service reachable over IPv4 without TLS on a private
> path, or run Loomwork on another target. Everything else below works with
> IPv6 (PostgreSQL clients, Node's `fetch`, Caddy).

App names are global on Fly: if `loomwork-*` is taken, change `app = ...` in
each file and the URLs that refer to the other apps.

## Setup

```bash
# from the repository root
for a in api worker admin gateway; do fly apps create loomwork-$a; done

# PostgreSQL: Fly Managed Postgres (or any PostgreSQL 15+ reachable from Fly).
# Create one cluster with two databases, loomwork_content and loomwork_admin
# (the admin migration creates loomwork_admin if the user may create databases).
#   CONTENT_URL=postgresql://...@<host>/loomwork_content
#   ADMIN_URL=postgresql://...@<host>/loomwork_admin

# Redis-compatible store: `fly redis create` (Upstash; see the blocker above)
#   REDIS_URL=redis://default:<password>@<host>:6379

# Media: Tigris, public bucket (prints AWS_* values)
fly storage create --public -a loomwork-api
#   S3_ENDPOINT=https://fly.storage.tigris.dev  S3_BUCKET=<BUCKET_NAME>
#   S3_PUBLIC_URL=https://<BUCKET_NAME>.fly.storage.tigris.dev
#   S3_ACCESS_KEY_ID=<AWS_ACCESS_KEY_ID>  S3_SECRET_ACCESS_KEY=<AWS_SECRET_ACCESS_KEY>

# Secrets: generate once, keep a copy somewhere safe
PROV=$(openssl rand -hex 32); JWT=$(openssl rand -hex 32)
AUTH=$(openssl rand -hex 32); KEK=$(openssl rand -hex 32)
COM=$(openssl rand -hex 32)   # COMMERCE_SECRET_KEY: seals payment credentials; never change it later
S3="S3_ENDPOINT=... S3_BUCKET=... S3_PUBLIC_URL=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=..."

fly secrets set -a loomwork-api --stage DATABASE_URL="$CONTENT_URL" REDIS_URL="$REDIS_URL" \
  JWT_SECRET="$JWT" PROVISIONING_SECRET="$PROV" COMMERCE_SECRET_KEY="$COM" $S3
fly secrets set -a loomwork-worker --stage DATABASE_URL="$CONTENT_URL" ADMIN_DATABASE_URL="$ADMIN_URL" \
  REDIS_URL="$REDIS_URL" JWT_SECRET="$JWT" PROVISIONING_SECRET="$PROV" COMMERCE_SECRET_KEY="$COM" \
  BETTER_AUTH_SECRET="$AUTH" KEY_ENCRYPTION_SECRET="$KEK" LOOMWORK_ADMIN_EMAIL=you@example.com $S3
fly secrets set -a loomwork-admin --stage DATABASE_URL="$ADMIN_URL" BETTER_AUTH_SECRET="$AUTH" \
  PROVISIONING_SECRET="$PROV" KEY_ENCRYPTION_SECRET="$KEK"
```

## Deploy (order matters)

```bash
fly deploy . --config deploy/fly/worker.fly.toml --dockerfile deploy/images/release.Dockerfile  # migrates first
fly deploy . --config deploy/fly/api.fly.toml    --dockerfile api/Dockerfile
fly deploy . --config deploy/fly/admin.fly.toml  --dockerfile admin/Dockerfile
fly deploy deploy/gateway --config deploy/fly/gateway.fly.toml --dockerfile deploy/gateway/Dockerfile

# First super admin (password printed once)
fly ssh console -a loomwork-worker -C "loomwork-release bootstrap"
```

Make sure `loomwork-api` has no public IPs: `fly ips list -a loomwork-api`
(release any with `fly ips release`). Upgrades: the same four commands in the
same order; the worker's release command migrates before anything else changes.

## Custom domains

`fly certs add cms.example.com -a loomwork-admin` and
`fly certs add api.example.com -a loomwork-gateway`, then update
`NEXT_PUBLIC_APP_URL` (build arg and env), `BETTER_AUTH_URL`, `CORS_ORIGINS`,
`PREVIEW_BASE_URL`, `API_PUBLIC_URL`, `ADMIN_PUBLIC_URL` and redeploy.

`api.fly.toml` also sets `TRUST_PROXY = "2"` (Fly's proxy, then the gateway),
`COMMERCE_TEST_ONLY` (`true` refuses live payment keys, for demos) and
`MCP_ENABLED` (`true` serves the MCP server at `/mcp`).

## Operations

- **Logs**: `fly logs -a loomwork-api` (and the others).
- **Health**: Fly checks `/health` (api), `/login` (admin), `/_gateway/health`.
- **Metrics**: `[metrics]` in `api.fly.toml` lets Fly's managed Prometheus
  scrape `/metrics` privately (Grafana at fly-metrics.net).
- **Scaling**: `fly scale count 2 -a loomwork-worker`, `fly scale vm ...`.
- **Backups**: your PostgreSQL provider's backups plus
  [../README.md#backups](../README.md#backups).

## Costs (rough, verify on Fly's pricing page)

Four shared-cpu-1x machines (three with 1 GB) ~$20-25, Managed Postgres from
~$40 (or less with an external provider), Upstash Redis pay-as-you-go,
Tigris storage + requests → roughly **$30-80/month** depending on the database.

Validated: the TOML files parse; the release image and gateway image were
built and run locally; `API_HOST=::` was checked to serve on IPv6 and IPv4.
Not deployed to Fly by the template authors (and blocked on the Redis/IPv6 app
change for a fully private setup).
