# Deploying Loomwork

Templates and guides for running Loomwork in production. For local use, the
root `docker compose up` is all you need (see the [root README](../README.md)).

| Folder | Target | What you get |
|--------|--------|--------------|
| [`docker-host/`](docker-host/) | Any Linux VM with Docker | `docker-compose.prod.yml` + Caddy (automatic HTTPS), secret generator, backup script |
| [`azure/`](azure/) | Azure Container Apps | Bicep + Azure Developer CLI (`azd provision && azd deploy`) |
| [`aws/`](aws/) | AWS ECS Fargate | OpenTofu/Terraform module (ALB, RDS, ElastiCache Valkey, S3) |
| [`gcp/`](gcp/) | Google Cloud Run | OpenTofu/Terraform module (Cloud SQL, Memorystore, Cloud Storage) |
| [`render/`](render/) | Render | Blueprint (`render.yaml`) |
| [`fly/`](fly/) | Fly.io | `fly.toml` per app |
| [`railway/`](railway/) | Railway | Step-by-step guide (Railway templates are built in its UI) |
| [`gateway/`](gateway/) | shared | Caddy image that keeps `/v2/internal/*` and `/metrics` private where the platform cannot |
| [`images/`](images/) | shared | "Release" image: worker + both migrations + bootstrap, for platforms without Dockerfile build targets |

## Choosing a target

Cost figures are **rough estimates for a small, low-traffic install, in USD per
month, before taxes and data transfer. Prices change: verify them with each
provider's calculator before you decide.**

| Target | Setup effort | Rough monthly cost | Database / Redis / storage | You manage |
|--------|--------------|--------------------|-----------------------------|------------|
| Docker host | Low (1 hour) | $10-40 (one 2 vCPU / 4 GB VM) + storage | Self-managed in containers; external bucket | OS updates, backups, Postgres, scaling |
| Render | Low | $50-60 | Managed Postgres + Key Value; external bucket | Little; migration order on upgrades |
| Railway | Low-medium (UI) | $20-50 (usage-based) | Managed plugins; external bucket | Little; see IPv6 note |
| Fly.io | Medium | $30-80 | Managed or external Postgres, Upstash, Tigris | Some; blocked on an app change (Redis over IPv6) |
| Azure | Medium (`azd`) | $85-140 | Managed Postgres, Valkey container, Blob | Little |
| Google Cloud | Medium-high | $100-150 | Managed Cloud SQL, Memorystore, GCS | Little |
| AWS | Medium-high | $120-150 ($85-115 without NAT) | Managed RDS, ElastiCache, S3 | Little |

Start with **Docker host** if you are evaluating or have a single team; pick
the cloud matching where the rest of your systems live; pick Render/Railway if
you want the least operations work.

## Architecture (the same everywhere)

```
                         ┌─────────────────────────── public ───────────────────────────┐
  browsers / editors ──▶ │ Admin UI  (Next.js, :3801)                                  │
  sites / apps       ──▶ │ edge: Caddy, ALB rules or the gateway image                 │
                         │   /v2/*  ─────────────────────────────┐                     │
                         │   /v2/internal/*, /metrics ──▶ 404    │                     │
                         └───────────────────────────────────────┼─────────────────────┘
                                                                 ▼
   Admin UI ── CMS_API_URL (private network, incl. /v2/internal) ─▶ CMS API (Fastify, :3800, /health)
                                                                    │
                       job worker (same image, node dist/jobs/worker.js, no ingress)
                                                                    │
                ┌───────────────────────┬───────────────────────────┼──────────────────────┐
                ▼                       ▼                           ▼                      ▼
     PostgreSQL: content DB     PostgreSQL: admin DB         Valkey / Redis        Object storage (media,
     (API, worker)              (Admin UI)                   (BullMQ queues)       publicly readable)

   one-off: migrate-content (api `migrate` target) · migrate-admin (admin `tools` target,
            prisma migrate deploy --config prisma/prisma.config.ts) · bootstrap (admin `tools` target)
```

**Keeping `/v2/internal/*` private.** The provisioning routes (spec 049) are
authenticated with `PROVISIONING_SECRET`, but must also never be reachable
from the internet. Every template uses the same rule: the Admin UI talks to
the API over the private network, and the public edge refuses
`/v2/internal/*` (and `/metrics`):

- Docker host: Caddy `respond 404` on the API host.
- AWS: ALB listener rule (fixed 404) above the API forward rule.
- Azure, Google Cloud, Render, Fly, Railway: the API has **no public ingress**;
  the public delivery endpoint is the [`gateway`](gateway/) image (Caddy) that
  forwards everything else. These platforms cannot block paths themselves.

**Images.** There are no published images yet: every template builds from this
repository (`api/Dockerfile`: `runtime`, `migrate`; `admin/Dockerfile`:
`runtime`, `tools`). The Admin UI's public URL is compiled into its browser
bundle (`NEXT_PUBLIC_APP_URL` build argument): rebuild the admin image when
that URL changes.

## Environment variables

Every variable from `.env.example`, `api/.env.example` and `admin/.env.example`,
plus the few the code reads that those files do not list. **Secret** = keep it
in the platform's secret store; never commit it.

### CMS API and worker

| Variable | Purpose | Secret | Default |
|----------|---------|--------|---------|
| `DATABASE_URL` | Content database (`postgresql://…`) | yes (password) | — (required) |
| `ADMIN_DATABASE_URL` | Admin database. Read by the API's config but not used at runtime today; the release image uses it for admin migrations/bootstrap | yes | unset |
| `REDIS_URL` | Valkey/Redis for job queues; `redis://` or `rediss://` (TLS), ACL usernames and IPv6 hosts supported | yes if it has a password | `redis://localhost:6379` |
| `JWT_SECRET` | Signs legacy API admin JWTs when `LEGACY_ADMIN_AUTH` is on; ≥ 32 characters | **yes** | refused in production unless `ALLOW_INSECURE_DEFAULT_SECRETS=true` |
| `PROVISIONING_SECRET` | Shared with the Admin UI; authenticates `/v2/internal/*`; routes disabled when unset | **yes** | unset |
| `COMMERCE_SECRET_KEY` | Encrypts payment provider credentials; never change after first use | **yes** | refused in production unless opted in |
| `ALLOW_INSECURE_DEFAULT_SECRETS` | `true` lets the API start with a known built-in default secret (logs a warning). Local compose only; never in real deployments | no | unset / false |
| `LEGACY_ADMIN_AUTH` | `true` enables the legacy `/v2/admin/auth` login routes and JWT acceptance | no | `false` |
| `METRICS_TOKEN` | When set, `/metrics` requires `Authorization: Bearer <token>`. In production with no token, `/metrics` returns 404 | **yes** when used | unset (404 in production) |
| `OUTBOUND_ALLOWED_HOSTS` | Comma-separated host names, `.suffix` patterns or CIDR ranges the API may call even when they resolve to private addresses (webhooks, media from URL). Outside production, private addresses are allowed without this | no | unset |
| `WEBHOOK_ALLOWED_HOSTS` | Comma-separated host names and `.suffix` patterns. When set, webhooks (content webhooks and the form pipeline's webhook step) may call only these hosts. Set it when every site you serve is under hosts you know, for example `.example.com`. In production webhook URLs must also be https. |
| `VISITOR_IP_TRUSTED_PROXIES` | Which callers may tell the API a visitor's address with `X-Loomwork-Visitor-IP`: addresses, CIDR ranges, or `private` (loopback and the private ranges). Set it to your site servers' addresses, or to `private` when they reach the API over a private network. Unset, any caller with an API key may, which lets a key holder choose the address their requests are counted and stored under. The sites' `LOOMWORK_API_INTERNAL_URL` is the matching setting: the API's private address, used by the running site for server-to-server calls. |
| `SHARE_CARDS` | Generated share images (spec 070): `queue` (the worker draws them; the default when `REDIS_URL` is set), `inline` (the API process draws them after a save) or `off`. The fonts are unpacked to the temporary folder (`TMPDIR`) on first use, about 15 MB; a read-only root file system needs a writable `TMPDIR`. |
| `RATE_LIMIT_STORE` | `redis` or `memory`. Defaults to `redis` in production, so API replicas share one count and a restart does not reset it; if Redis is unreachable, counting falls back to memory. |
| `MEDIA_INLINE_PDF` | Uploaded files that are not images, video or audio are stored as downloads (`Content-Disposition: attachment`, `nosniff`), so a browser never opens them as a document on the media host. `true` keeps PDFs viewable in the browser. Applies to files uploaded after the change. |
| `API_PORT` | Listen port | no | `3800` |
| `API_HOST` | Listen address (`0.0.0.0`; `::` on IPv6 private networks) | no | `0.0.0.0` |
| `NODE_ENV` | `production` in every deployment | no | `development` (images set `production`) |
| `LOG_LEVEL` | `trace` … `fatal` | no | `info` |
| `CORS_ORIGINS` | Comma-separated browser origins allowed (the Admin UI URL) | no | `http://localhost:3801` |
| `RATE_LIMIT_MAX` | Requests per window per client IP | no | `1000` |
| `RATE_LIMIT_WINDOW_MS` | Rate limit window | no | `60000` |
| `MCP_ENABLED` | `true` serves the MCP server for AI agents at `/mcp` (same API keys; write tools only for write keys) | no | `false` |
| `PREVIEW_BASE_URL` | Where preview links open, if not on the Admin UI's preview page: the address of your own preview page, without the token | no | `<ADMIN_PUBLIC_URL>/preview`; without `ADMIN_PUBLIC_URL`, the API's own `/preview` (JSON) |
| `ADMIN_PUBLIC_URL` | The Admin UI's public address: links in review emails, and where preview links open | no | — |

On the **Admin UI**, for the preview page that those links open:

| Variable | Purpose | Secret | Default |
|----------|---------|--------|---------|
| `ADMIN_TRUSTED_PROXY_HOPS` | How many proxies in front of the Admin UI add the caller's address to `X-Forwarded-For` (`1` behind one load balancer or Caddy, `2` behind a platform's edge and its gateway, one more behind a CDN). The preview page signs that address for the API, so each reviewer of a preview link has their own rate limit and lock. Too low names a proxy as every reviewer (they share one allowance); too high believes an address the caller chose. Unset: no address is believed and reviewers share one allowance | no | unset |
| `AZURE_STORAGE_PUBLIC_URL` / `S3_PUBLIC_URL` | Also read at run time by the preview page: only pictures under this address are shown to a reviewer | no | — |
| `STORAGE_DRIVER` | `azure`, `s3` or `none` | no | auto-detected (azure → s3 → none) |
| `AZURE_STORAGE_CONNECTION_STRING` | Azure Blob account | **yes** | — |
| `AZURE_STORAGE_CONTAINER` | Container name | no | `media` |
| `AZURE_STORAGE_PUBLIC_URL` | Public base URL (CDN) | no | container URL |
| `S3_ENDPOINT` | S3-compatible endpoint (omit for AWS S3) | no | AWS |
| `S3_REGION` | Region (`auto` for R2/GCS) | no | `auto` |
| `S3_ACCESS_KEY_ID` | Access key | yes (store with the secret key) | — |
| `S3_SECRET_ACCESS_KEY` | Secret key | **yes** | — |
| `S3_BUCKET` | Bucket | no | — |
| `S3_PUBLIC_URL` | Public base URL of the bucket or CDN | no | — (required for s3) |
| `S3_FORCE_PATH_STYLE` | Path-style URLs (`true` for GCS, some self-hosted) | no | `false` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL` | Legacy names still mapped onto the s3 driver; prefer `S3_*` | secret key: yes | — |
| `IMAGEFLOW_URL` | Image transformation server used for transform URLs (optional; not deployed by these templates) | no | `http://localhost:8080` |
| `IMAGEFLOW_SECURITY_KEY` | Signs transform URLs | **yes** | unset |
| `IMAGEFLOW_ALLOW_UNSIGNED` | Allow unsigned transform URLs | no | `true` (set `false` with a key) |
| `AUDIT_RETENTION_UNSCOPED` | How long the worker's daily prune keeps API audit events that belong to no organization (`30d`, `60d`, `90d`, `180d`, `365d`, `730d`); per-tenant retention is set in the Admin UI | no | unset (kept) |

### Admin UI (and the admin migration/bootstrap jobs)

| Variable | Purpose | Secret | Default |
|----------|---------|--------|---------|
| `DATABASE_URL` | Admin database | yes (password) | — (required) |
| `CMS_API_URL` | Private URL of the API (incl. scheme) | no | `http://localhost:3800` |
| `NEXT_PUBLIC_APP_URL` | URL people open the Admin UI at; **build argument and runtime variable** | no | `http://localhost:3801` |
| `BETTER_AUTH_URL` | Auth base URL (read by the auth library); same as above | no | derived |
| `BETTER_AUTH_SECRET` | Session/auth signing secret (read by the auth library) | **yes** | refused in production unless opted in |
| `PROVISIONING_SECRET` | Same value as the API's | **yes** | unset |
| `KEY_ENCRYPTION_SECRET` | Encrypts stored API keys; **never change after first use** | **yes** | refused in production unless opted in |
| `ALLOW_INSECURE_DEFAULT_SECRETS` | Same meaning as on the API; local compose only | no | unset / false |
| `ADMIN_SIGNUP` | `invite` (default): a new account needs a valid invite. `open`: anyone who can reach the Admin UI can register | no | `invite` |
| `AUTH_CAPTCHA_PROVIDER`, `AUTH_CAPTCHA_SITE_KEY`, `AUTH_CAPTCHA_SECRET_KEY` | Captcha on sign-in, sign-in links, forgot password and register: `turnstile`, `recaptcha` or `hcaptcha`, with that provider's keys. Off unless all three are set | secret key: **yes** | unset |
| `REQUIRE_SUPER_ADMIN_TWO_FACTOR` | Super admins must use two-factor sign-in. `false` lifts that, and only together with `ALLOW_INSECURE_DEFAULT_SECRETS=true`: local compose only | no | required |
| `AUTH_RATE_LIMITS` | `off` removes the sign-in rate limits, and only together with `ALLOW_INSECURE_DEFAULT_SECRETS=true`: local test stacks only | no | on |
| `PORT` | Listen port | no | `3801` (image) |
| `HOSTNAME` | Listen address | no | `0.0.0.0` (image) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google sign-in | secret: **yes** | unset |
| `ENABLE_GOOGLE_AUTH` | Documented flag; not read by the current code | no | `false` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Admin UI email through Resend (password reset, email verification, invitations); the sender's domain must be verified in Resend. Without both, nothing is sent and production logs only a warning (never links). `EMAIL_PROVIDER` is no longer needed | API key: **yes** | unset |
| `PRISMA_LOG_QUERIES` | Log SQL queries | no | `false` in production |
| `AUDIT_RETENTION_UNSCOPED` | `audit:prune` only: how long to keep Admin audit entries without a tenant (failed sign-ins, super admin actions) | no | unset (kept) |

### Bootstrap (first super admin; admin `tools` image)

| Variable | Purpose | Secret | Default |
|----------|---------|--------|---------|
| `LOOMWORK_ADMIN_EMAIL` | Super admin email | no | `admin@loomwork.local` |
| `LOOMWORK_ADMIN_PASSWORD` | 12+ characters; generated and printed once when unset | **yes** | generated |
| `LOOMWORK_ADMIN_NAME` | Display name | no | `Loomwork Admin` |
| `LOOMWORK_DEMO_TENANT` | Create a "Demo" tenant (templates set `false`) | no | `true` |
| `ADMIN_PUBLIC_URL` | URL printed in the banner | no | `NEXT_PUBLIC_APP_URL` |

### Local compose only (root `.env.example`; not used by these templates)

`API_PORT`, `ADMIN_PORT`, `CONTENT_DB_PORT`, `ADMIN_DB_PORT`, `REDIS_PORT`,
`AZURITE_BLOB_PORT` (host ports); `CONTENT_DB_NAME`, `CONTENT_DB_USER`,
`CONTENT_DB_PASSWORD`, `ADMIN_DB_NAME`, `ADMIN_DB_USER`, `ADMIN_DB_PASSWORD`
(compose databases; passwords are secrets); `PREVIEW_API_PORT`,
`PREVIEW_ADMIN_PORT`, `PREVIEW_CONTENT_DB_PORT`, `PREVIEW_ADMIN_DB_PORT`,
`PREVIEW_REDIS_PORT` (preview instance); `ADMIN_PUBLIC_URL`; `LOOMWORK_TAG`
(image tag). The docker-host template has its own
[`.env.example`](docker-host/.env.example).

## Media storage

The API stores uploads in object storage and returns public URLs, so the
bucket/container must allow **anonymous read of objects** (not listing, not
writing). This is by design (see [SECURITY.md](../SECURITY.md)); CMS backups
live in the database, not there.

- Azure Blob: container with public access level *Blob* (the driver creates
  `media` that way if missing); the account must allow blob public access.
- AWS S3: bucket policy granting `s3:GetObject` on `arn:aws:s3:::bucket/*`,
  Block Public Access off for policies, ACLs disabled.
- Cloudflare R2 / Backblaze B2 / DigitalOcean Spaces / Tigris: enable public
  access (or a public custom domain) and set `S3_PUBLIC_URL` to it.
- Google Cloud Storage: `allUsers` → Storage Object Viewer, S3 interoperability
  with an HMAC key, `S3_ENDPOINT=https://storage.googleapis.com`,
  `S3_FORCE_PATH_STYLE=true`, `AWS_REQUEST_CHECKSUM_CALCULATION=WHEN_REQUIRED`.
- A CDN in front (`AZURE_STORAGE_PUBLIC_URL` / `S3_PUBLIC_URL`) is recommended
  for production traffic.

## Security checklist

- [ ] `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`,
      `JWT_SECRET`, `COMMERCE_SECRET_KEY` and database/Redis passwords are
      generated (e.g. `openssl rand -hex 32`), unique per deployment, stored in
      the platform's secret store, and never the development defaults.
      `ALLOW_INSECURE_DEFAULT_SECRETS` is unset.
- [ ] `ADMIN_SIGNUP` is `invite` unless you deliberately want open registration.
- [ ] `METRICS_TOKEN` is set if you scrape `/metrics`, otherwise `/metrics`
      returns 404 in production.
- [ ] `KEY_ENCRYPTION_SECRET` is backed up somewhere safe and never rotated
      casually (stored API keys become unreadable).
- [ ] `/v2/internal/*` returns 404 from the internet:
      `curl -i https://api.example.com/v2/internal/organizations/x` (and
      `/metrics`). The Admin UI reaches the API privately.
- [ ] PostgreSQL and Redis have no public endpoints (private network / security
      groups only); TLS to PostgreSQL where the provider offers it.
- [ ] HTTPS everywhere; HTTP redirects to HTTPS.
- [ ] `CORS_ORIGINS` is exactly the Admin UI origin.
- [ ] Media bucket allows public **read of objects only**; no listing, no
      anonymous writes.
- [ ] The bootstrap password was changed after the first sign-in; the Demo
      tenant is off (`LOOMWORK_DEMO_TENANT=false`) in production.
- [ ] Infrastructure state (OpenTofu/Terraform) is stored encrypted and
      access-controlled: it contains generated secrets.
- [ ] Logs do not leave your control unredacted (read tokens can appear in
      request URLs as `?auth_token=`).
- [ ] Report vulnerabilities as described in [SECURITY.md](../SECURITY.md).

## Migrations, bootstrap and upgrades

Order for the **first deploy** and for **every upgrade**:

1. Build the images for the new version.
2. Back up both databases (see below).
3. Run `migrate-content` (api `migrate` target: `prisma migrate deploy`) and
   `migrate-admin` (admin `tools` target:
   `prisma migrate deploy --config prisma/prisma.config.ts`). Both are
   idempotent; the admin migration creates `loomwork_admin` if it is missing
   and the user may create databases.
4. Roll out the API, the worker and the Admin UI.
5. First deploy only: run `bootstrap` (admin `tools` target, default command)
   once the API is up. It is idempotent; the generated password is printed only
   the first time. Read it from that job's logs, then change it.

How each template does it: docker-host (compose dependencies, on every `up`),
Azure (`predeploy`/`postdeploy` hooks with Container Apps Jobs), AWS (one-off
ECS tasks), Google Cloud (Cloud Run jobs), Render/Fly/Railway (the worker's
pre-deploy/release command `loomwork-release migrate`; bootstrap with
`loomwork-release bootstrap` from a shell).

Migrations are forward-only. To roll back an app version, keep the database as
is if the migration was additive, or restore the backup taken in step 2.

## Audit log pruning (spec 056)

Each tenant chooses how long audit entries are kept (Admin UI, **Settings →
Audit Log**; default: forever). Two daily jobs delete older entries, and
**deleted entries cannot be recovered**:

- **API events**: the worker schedules its own repeatable `audit-prune` job
  (03:30 UTC). Nothing to configure; the worker must be running.
- **Admin entries**: run `audit:prune` once a day with the admin `tools` image
  (or the release image) and the admin database URL:

  ```sh
  # admin tools image
  node_modules/.bin/tsx scripts/audit-prune.ts
  # release image (deploy/images/release.Dockerfile)
  sh -c 'cd /repo/admin && DATABASE_URL="$ADMIN_DATABASE_URL" node_modules/.bin/tsx scripts/audit-prune.ts'
  # from a checkout
  pnpm --filter admin audit:prune [tenantId]
  ```

  Schedule it with the platform's scheduler: a cron entry on a Docker host, an
  ECS scheduled task, a Cloud Run job with Cloud Scheduler, a Container Apps
  scheduled job, a Render cron job, or a Railway cron service (see
  [railway/README.md](railway/README.md#audit-log-pruning)). It exits after one
  run and does nothing for tenants that keep entries forever.

Each run records one `audit.pruned` entry per tenant with the count and cutoff.

## Backups

Three things hold data:

1. **The two PostgreSQL databases.** Use the provider's automated backups and
   point-in-time restore (RDS, Cloud SQL, Flexible Server, Render, ...) or
   `pg_dump` (docker-host `backup.sh`). Test a restore regularly.
2. **The CMS's own on-demand backups** (spec 032/050: tenant/environment export
   and backup in the Admin UI) are **content-only packages** (pages, posts,
   collections, media metadata, forms, site settings; not form submissions,
   orders, API keys, webhooks, users or audit logs). They are stored gzip-
   compressed in the content database and are **not encrypted by Loomwork**.
   Database backups include them; exports you download are your copies.
3. **Nightly package backups** (optional): the worker's `backups:nightly` job
   (02:30 UTC) does nothing until `BACKUP_S3_*` is set. Then it uploads the same
   kind of content package to a private S3-compatible bucket (retention
   `BACKUP_RETENTION_DAYS`, default 30). Wire those variables in the templates
   when you want off-database copies; encrypt the bucket with the provider's
   server-side encryption.
4. **Media in object storage.** Enable versioning/soft delete and, if needed,
   cross-region replication, or sync to another bucket (`rclone sync`).

Also keep the secrets (especially `KEY_ENCRYPTION_SECRET` and
`COMMERCE_SECRET_KEY`) with the backups, separately protected. Valkey/Redis only
holds queued jobs; it does not need backups.

## Observability

- **Health**: API `GET /health` (liveness, no dependencies) and
  `GET /health/ready` (checks the database and Redis); Admin UI `GET /login`
  (200 when up); gateway `GET /_gateway/health`.
- **Logs**: JSON (pino) on stdout from the API and worker; Next.js logs from
  the Admin UI. Each template ships them to the platform's log service
  (CloudWatch, Log Analytics, Cloud Logging, ...).
- **Metrics**: `GET /metrics` on the API serves Prometheus metrics (spec 018).
  It is blocked at every public edge. In production it also returns 404 unless
  `METRICS_TOKEN` is set, in which case scrape it with
  `Authorization: Bearer <token>` from inside the private network.
- **Alerts** worth setting: API 5xx rate, `/health/ready` failures, worker not
  running, database CPU/storage, queue backlog.

## App changes that would help

These templates work around the following; each would simplify or harden a
deployment:

1. **Redis TLS and IPv6** (done): `REDIS_URL` accepts `rediss://` (TLS), ACL
   usernames and IPv6 hosts (`family: 0`). The AWS and GCP templates enable
   transit encryption and use `rediss://`.
2. **Trust proxy** (done): set `TRUST_PROXY` to the number of proxy hops in
   front of the API (`1` behind one load balancer or Caddy, `2` behind a
   platform proxy plus the gateway), `true`, or a list of addresses/CIDRs, so
   rate limits and audit logs see real client IPs.
3. **`/metrics` token** (done): set `METRICS_TOKEN`; without it, production
   returns 404. Edge rules remain a second layer.
4. **S3 credentials from the environment's identity**: the s3 driver requires
   `S3_ACCESS_KEY_ID`/`S3_SECRET_ACCESS_KEY`; allowing the SDK's default
   credential chain would let AWS use the task role (no long-lived keys).
   Same for Azure (managed identity instead of a connection string).
5. **PostgreSQL CA for node-postgres**: the Admin UI's `pg` pool treats
   `sslmode=require` as "verify the certificate"; RDS needs `no-verify` or
   `NODE_EXTRA_CA_CERTS` with the RDS bundle. A `DATABASE_CA_CERT` option would allow full verification.
6. **Migrations in the runtime images** (or published images with all targets):
   platforms that cannot select a build target need the separate release image.
7. **Scheme-less `CMS_API_URL`** (or `CMS_API_HOSTPORT`): Render's Blueprint can
   only inject `host:port` for private services.
8. **Worker health endpoint**: a small HTTP health port would let orchestrators
   check the worker.
9. **Published images** (e.g. GHCR) for `api`, `api-migrate`, `admin`,
    `admin-tools`, `release`, `gateway` would remove the build step from every
    guide (the Admin UI would need its URL at runtime instead of build time).
10. **Encrypted, capped CMS backups**: on-demand and nightly packages are still
    content-only and unencrypted; streaming and encryption would harden large
    tenants and the docker-host `backup.sh` (which also copies `.env` next to
    the dumps).

## Validation status

| Template | Validated with | Not validated |
|----------|----------------|---------------|
| docker-host | `docker compose config -q`; full stack started locally with `*.localhost` domains: migrations, bootstrap, healthchecks, Caddy blocking `/v2/internal/*` and `/metrics`, `backup.sh` + `pg_restore` | Real ACME certificates; external storage |
| gateway, release image | Built; gateway path blocking tested; release image ran both migrations (incl. creating the admin database) and the worker | — |
| azure | `az bicep build` / `az bicep lint`: no errors or warnings; hook scripts with `shellcheck`; `az` command syntax | `azd provision`/`deploy` against a subscription |
| aws | `tofu init -backend=false`, `tofu validate`, `tofu fmt -check` | `tofu plan`/`apply` (needs an AWS account) |
| gcp | `tofu init -backend=false`, `tofu validate`, `tofu fmt -check` | `tofu plan`/`apply` (needs a project) |
| render | Blueprint JSON schema | A Render deploy |
| fly | TOML parse | `fly deploy`; Redis over IPv6 needs an app change |
| railway | — (UI-driven) | A Railway deploy |
