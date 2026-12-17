# Loomwork on Render (Blueprint)

[`render.yaml`](render.yaml) describes the whole stack. Everything except the
gateway and the Admin UI stays on Render's private network.

| Service | Type | Notes |
|---------|------|-------|
| `loomwork-gateway` | web (Docker, `deploy/gateway`) | Public delivery API; Caddy forwards to the private API and returns 404 for `/v2/internal/*` and `/metrics` |
| `loomwork-admin` | web (Docker, `admin/Dockerfile`) | Admin UI; health check `/login` |
| `loomwork-api` | private service (Docker, `api/Dockerfile`) | CMS API on port 3800, no public URL |
| `loomwork-worker` | background worker (Docker, `deploy/images/release.Dockerfile`) | Job worker; **pre-deploy command migrates both databases** |
| `loomwork-kv` | Key Value (Valkey) | `noeviction`, private only |
| `loomwork-content-db`, `loomwork-admin-db` | PostgreSQL 16 | private only |

Why the worker uses a different Dockerfile: Render builds the last stage of a
Dockerfile and cannot select a target, and a pre-deploy command runs inside the
service's own image. `release.Dockerfile` contains the worker plus both Prisma
CLIs, so its pre-deploy command (`loomwork-release migrate`) can migrate the
content and admin databases.

## Deploy

1. Fork the repository and edit `deploy/render/render.yaml`: the `loomwork-urls`
   group (your Admin UI URL and public API URL), plans and region.
2. Render dashboard → **New → Blueprint**, pick the fork, set **Blueprint path**
   to `deploy/render/render.yaml`. Render prompts for the `sync: false` values;
   leave `CMS_API_URL` empty for now.
3. After the services exist, open `loomwork-api` → **Connect** → internal
   address (e.g. `loomwork-api-ab12:3800`) and set `CMS_API_URL` to
   `http://loomwork-api-ab12:3800` on `loomwork-admin` and `loomwork-worker`.
   (A scheme is required, so Blueprint `fromService` cannot fill it.)
4. Fill the `loomwork-storage` group (S3-compatible bucket, publicly readable;
   see [../README.md#media-storage](../README.md#media-storage)) and redeploy
   `loomwork-api` and `loomwork-worker`.
5. If you use Render's `onrender.com` URL for the Admin UI rather than a custom
   domain, put it in the `loomwork-urls` group and redeploy `loomwork-admin`
   (the URL is compiled into the image; Render passes environment variables as
   Docker build arguments).
6. Create the first super admin: `loomwork-worker` → **Shell** →
   `loomwork-release bootstrap` (prints the generated password once; set
   `LOOMWORK_ADMIN_EMAIL` on the worker first, or it uses `admin@loomwork.local`).

Custom domains: add `cms.example.com` to `loomwork-admin` and `api.example.com`
to `loomwork-gateway` under **Settings → Custom Domains** (TLS is automatic).

## Upgrades and migration order

Each push redeploys every service. The worker's pre-deploy command migrates
before the new worker starts, but the API and Admin UI deploy in parallel and
can come up before the migration finishes. For schema-changing releases, turn
off auto-deploy on `loomwork-api` and `loomwork-admin`, deploy
`loomwork-worker` first, then the other two (Deploy Hooks make this scriptable).

## One database instance instead of two

Two `basic-256mb` instances are the simplest wiring. To use one: delete
`loomwork-admin-db` from the Blueprint, and set the admin URLs by hand
(`sync: false`) to the content instance's internal URL with the database name
changed to `loomwork_admin`, on `loomwork-admin` (`DATABASE_URL`) and
`loomwork-worker` (`ADMIN_DATABASE_URL`). The first migration creates the
database (Prisma creates a missing database when the user is allowed to).

## Operations

- **Logs**: each service's Logs tab, or a log stream to your provider.
- **Health**: Render checks `/_gateway/health` (gateway) and `/login` (admin).
  The private API has no Render health check; `/health` and `/health/ready`
  are reachable on the private network.
- **Metrics**: `/metrics` is blocked at the gateway; scrape the private API
  from another Render service.
- **Backups**: Render Postgres has daily backups/point-in-time recovery on paid
  plans; also see [../README.md#backups](../README.md#backups).

## Costs (rough, verify on Render's pricing page)

Starter instances for gateway, admin, api and worker (4 × ~$7), two
basic-256mb databases (2 × ~$6), Key Value starter (~$10) → roughly
**$50-60/month**, plus your object storage.

## Limits

- **Client IPs / rate limiting**: the API does not trust `X-Forwarded-For` yet
  and sees the gateway's address for every client; keep `RATE_LIMIT_MAX`
  generous.
- The private network inside a Render region is used without TLS (Render's
  internal URLs for Postgres and Key Value are plain).

Validated: `render.yaml` against Render's published Blueprint JSON schema
(`https://render.com/schema/render.yaml.json`), and the release image was
built and run (migrations + worker) locally. Not deployed to Render by the
template authors.
