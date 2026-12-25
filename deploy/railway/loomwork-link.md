# Runbook: loomwork.link on Railway and Cloudflare

How the loomwork.link showcase is deployed: the website, the live CMS and the seven demo sites, all reading from one
Loomwork install with one tenant per site (spec 058, spec 059 §3). The general Railway guide is
[README.md](README.md) and the per-starter settings are in [starters.md](starters.md); this page is the concrete
setup for loomwork.link.

The host list comes from [`scripts/showcase/showcase.json`](../../scripts/showcase/showcase.json), which
`pnpm showcase:provision`, `pnpm showcase:reset` and `pnpm showcase:check` all read.

> **Do not start any Railway or Cloudflare step until Step 0 is signed off.** The whole showcase must run locally
> and be reviewed first.

## Contents

0. [Step 0: review locally](#step-0-review-locally)
1. [What gets deployed](#what-gets-deployed)
2. [Infrastructure (Railway project, Postgres, Valkey, R2)](#1-infrastructure)
3. [API, worker and Admin UI](#2-api-worker-and-admin-ui)
4. [Bootstrap](#3-bootstrap)
5. [Provisioning](#4-provisioning)
6. [Sites](#5-sites)
7. [DNS and Cloudflare](#6-dns-and-cloudflare)
8. [Checks](#7-checks)
9. [Operations: backups, demo reset, audit pruning, rollback](#operations)
10. [Variable reference](#variable-reference)

## Step 0: review locally

Everything below is first run on your machine with the same manifest, the same sample packages and the same
provisioning script, in its own Docker Compose project so it never touches your development stack.

```bash
pnpm install
pnpm samples:build                                   # builds samples/dist/*.loomwork.json
pnpm showcase:local                                  # options: --no-turnstile, --no-sites, --no-build
```

It generates the local secrets and passwords once (super admin `admin@loomwork.local`, the visitor's password, the
auth, provisioning, key and commerce secrets) into `.showcase/local-stack.env` and reuses them on every run.
Provisioning runs inside the compose network (`docker compose run bootstrap … scripts/showcase.ts provision
--local`), so no database port has to be reachable from your machine. A port that is taken stops the run with a
message; move a site with `SHOWCASE_LOCAL_PORTS="coffee=4508"` (site id, slug or service), which also writes
`.showcase/showcase.local.json` for `showcase:check --local`. Sites whose sample package or Dockerfile
is missing from the checkout are listed as skipped with the reason. Turnstile uses Cloudflare's always-pass test keys (`--no-turnstile` turns it off); email
is off (no `RESEND_API_KEY`); PostHog is off unless `POSTHOG_KEY` is set; commerce is test-only.

`pnpm showcase:local` (compose project `loomwork-showcase`) starts Postgres, Valkey and Azurite, the API, worker
and Admin UI, provisions the tenants exactly as production will be provisioned, and starts every site:

| What | URL |
|------|-----|
| API | http://localhost:3970 |
| Admin UI (stands in for cms.loomwork.link) | http://localhost:3971 |
| Azurite (media) | http://localhost:10170 |
| www (Loomwork website) | http://localhost:4500 |
| coffee (Ember & Oak, Next.js) | http://localhost:4501 |
| travel (Wayfarer Journal, Astro) | http://localhost:4502 |
| restaurant (Harbor Table, Nuxt) | http://localhost:4503 |
| saas (Relay, SvelteKit) | http://localhost:4504 |
| agency (Northlight Studio, ASP.NET Core) | http://localhost:4505 |
| dj (Halcyon Hart, SvelteKit) | http://localhost:4506 |
| launch (Volta, Astro) | http://localhost:4507 |

Ports come from `local` and each tenant's `local_port` in the manifest. Keys and secrets for the local run are
written to `.showcase/local.env` (git-ignored); never paste them anywhere.

Visitor login for the read-only demo: **demo@loomwork.link**, password `SHOWCASE_VISITOR_PASSWORD` in
`.showcase/local-stack.env`. Super admin: **admin@loomwork.local**, password `LOOMWORK_ADMIN_PASSWORD` in the same
file. `pnpm showcase:local` prints the URLs and these emails, never the passwords.

Run the smoke checks against the local stack (TLS and the apex redirect are reported as `skipped (local)`; keys are
read from `.showcase/local.env`):

```bash
pnpm showcase:check --local
```

Review checklist (sign off every line before Step 1):

- [ ] Each of the eight sites renders: home page, a listing, a detail page, navigation, images from media.
- [ ] Every demo site shows the demo banner on every page and "Fictitious, for demonstration only" next to
      prices, bookings and calls to action; the website (www) shows no demo banner.
- [ ] Contact form: submit one on a demo site; it lands in that tenant's Forms inbox in the Admin UI. Signed in as
      the visitor, the name and email are masked ("A••• L•••", "a•••@e•••.com") and exports are blocked.
- [ ] Test checkout: add a product to the cart on a shop-enabled demo, check out, and see the test-mode provider
      page (only with test credentials configured; the store must say test mode). The order shows in the Admin UI.
- [ ] Admin UI as the visitor: the read-only banner shows; settings, keys, webhooks and backups cannot be changed.
- [ ] Settings → Sample content: the gallery lists the sample sets; a dry run into a scratch environment works.
- [ ] Backups: a manual export/backup of one environment works and can be restored with a dry run.

Stop the stack with `pnpm showcase:local down` (keeps its data) or `pnpm showcase:local down --volumes` (deletes
it). `pnpm showcase:reset [set]` and `pnpm showcase:provision --local` also work against it when run with the
stack's `DATABASE_URL` (localhost:3973), `CMS_API_URL=http://localhost:3970` and the secrets from
`.showcase/local-stack.env`.
- [ ] `pnpm showcase:check --local` reports no failures.

Stop and remove the local stack when done:

```bash
pnpm showcase:local down
```

## What gets deployed

One Railway project, **`loomwork`**, with a **production** environment only.

| Host | Railway service | Source | Health check |
|------|-----------------|--------|--------------|
| www.loomwork.link | `website` | `website/` (see the note below) | `/robots.txt` |
| loomwork.link | none | Cloudflare redirect rule: 301 to www, keeping path and query | |
| api.loomwork.link | `api` | `api/Dockerfile` (`runtime`, the last stage) | `/health` |
| cms.loomwork.link | `admin` | `admin/Dockerfile` (`runtime`) | `/login` |
| coffee.loomwork.link | `site-coffee` | `starters/nextjs` | `/robots.txt` |
| travel.loomwork.link | `site-travel` | `starters/astro` | `/robots.txt` |
| restaurant.loomwork.link | `site-restaurant` | `starters/nuxt` | `/robots.txt` |
| saas.loomwork.link | `site-saas` | `starters/sveltekit` | `/robots.txt` |
| agency.loomwork.link | `site-agency` | `starters/aspnetcore` | `/healthz` |
| dj.loomwork.link | `site-dj` | `starters/sveltekit` | `/robots.txt` |
| launch.loomwork.link | `site-launch` | `starters/astro` | `/robots.txt` |
| media.loomwork.link | none | Cloudflare R2 bucket `loomwork-media` (public, custom domain) | |

Internal services (no public domain):

| Service | Source | Purpose |
|---------|--------|---------|
| `worker` | `deploy/images/release.Dockerfile` | Job worker (`node dist/jobs/worker.js`); its **pre-deploy command migrates both databases** |
| `Postgres` | Railway PostgreSQL | Databases `cms_content` and `cms_admin` |
| `Valkey` | Railway Valkey (or Redis) | Job queues (BullMQ) |
| `bootstrap` | `deploy/images/release.Dockerfile` | One-off: creates the super admin, then removed |
| `audit-prune` | `deploy/images/release.Dockerfile` | Cron, daily: `pnpm --filter admin audit:prune` |

Private R2 bucket `loomwork-backups` holds the nightly package backups.

**Why migrations run on the worker.** Spec 058 lists the migrations as pre-deploy commands on `api` and `admin`,
but the slim `runtime` images of `api/Dockerfile` and `admin/Dockerfile` do not contain the Prisma CLI, and Railway
always builds a Dockerfile's last stage (it cannot pick the `migrate` or `tools` target). The release image has both
Prisma CLIs, so the worker built from it runs `loomwork-release migrate` (content, then admin) before every deploy.
Deploy the worker first whenever a release has migrations.

**The website service.** `website/railway.json` is its config as code: it builds `website/Dockerfile` from the
repository root (root directory empty), checks `/robots.txt` and watches `website/**`, `samples/**`,
`packages/client/**`, `packages/forms/**`, `specs/**` and `CHANGELOG.md`. The image is the Astro site on the Node
adapter, listening on `$PORT`; marketing pages and the blog render on request from the Loomwork tenant, and the
docs, changelog and sample downloads are built into the image.

## 1. Infrastructure

### Railway project

1. **New Project → Empty project**, name it `loomwork`. Keep the default `production` environment; create no
   others.
2. Connect the GitHub repository (`sirforce/loomwork`) when adding the first service from GitHub.
3. **Project Settings → Shared Variables**: add the secrets in the table below (generate each with
   `openssl rand -hex 32`, enter them yourself; never commit or paste them in chat). Services reference them as
   `${{shared.NAME}}`.

| Shared variable | Used by | Never change after first use? |
|-----------------|---------|-------------------------------|
| `JWT_SECRET` | api, worker | changing it signs everyone out of preview links and form tokens |
| `PROVISIONING_SECRET` | api, worker, admin (same value everywhere), provisioning from your laptop | can be rotated (update all at once) |
| `KEY_ENCRYPTION_SECRET` | admin, worker (bootstrap), provisioning | **yes**: stored API keys become unreadable |
| `BETTER_AUTH_SECRET` | admin, worker (bootstrap) | changing it signs everyone out |
| `COMMERCE_SECRET_KEY` | api, worker | **yes**: stored payment provider credentials become unreadable |

`COMMERCE_SECRET_KEY` can be any string (it is hashed to an AES-256 key); 32 random bytes in hex is plenty. In
Railway templates, `${{ secret(64) }}` generates such a value.

### Postgres

1. **+ New → Database → PostgreSQL**, service name `Postgres`.
2. Create the two databases (Railway's own database is `railway`; leave it unused):

   ```bash
   railway link            # project loomwork, environment production
   railway connect Postgres
   ```

   ```sql
   CREATE DATABASE cms_content;
   CREATE DATABASE cms_admin;
   ```

3. **Backups**: Postgres service → **Backups** → enable scheduled backups (daily, plus weekly if offered). These
   are volume snapshots, restored per service from the same tab.
4. **TCP proxy**: keep the public TCP proxy that Railway's Postgres template enables. It is needed only for
   running `pnpm showcase:provision` from your laptop (step 4); you may turn it off between provisioning runs.

Connection URLs used below (Railway reference variables; the Postgres template exposes `PGUSER`, `PGPASSWORD`,
`PGHOST`, `PGPORT` and `DATABASE_PUBLIC_URL`):

```
CONTENT_DB = postgresql://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/cms_content
ADMIN_DB   = postgresql://${{Postgres.PGUSER}}:${{Postgres.PGPASSWORD}}@${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/cms_admin
```

### Valkey

1. **+ New → Database**, pick Valkey (or Redis if Valkey is not offered), service name `Valkey`.
2. Set `maxmemory-policy noeviction` (the job queue needs it): custom start command
   `valkey-server --maxmemory-policy noeviction` plus the template's own arguments, or `CONFIG SET` once over
   `railway connect Valkey`.
3. The connection URL variable is shown on the service's **Variables** tab (`REDIS_URL` on the Redis template; the
   Valkey template may name it differently). Below it is written `${{Valkey.REDIS_URL}}`; use the name your
   service shows. The API resolves IPv4 and IPv6 hosts, so the private `*.railway.internal` address works.

### Cloudflare R2

Create in the Cloudflare dashboard (account that holds the loomwork.link zone):

| Bucket | Access | Settings |
|--------|--------|----------|
| `loomwork-media` | public through its custom domain | **Settings → Custom Domains → Connect** `media.loomwork.link` (Cloudflare creates the DNS record). Leave the `r2.dev` URL disabled. |
| `loomwork-backups` | private | No public access, no custom domain. Optional backstop: an object lifecycle rule deleting objects after 35 days (the backup job keeps 30). |

API tokens (**R2 → Manage R2 API Tokens → Create API token**), one per bucket so a leaked media key cannot read the
backups:

| Token | Permission | Scope | Goes into |
|-------|------------|-------|-----------|
| `loomwork-media` | Object Read & Write | bucket `loomwork-media` only | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` on api and worker |
| `loomwork-backups` | Object Read & Write | bucket `loomwork-backups` only | `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` on worker and api |

The S3 endpoint for both is `https://<account-id>.r2.cloudflarestorage.com` (shown with the token).

## 2. API, worker and Admin UI

Create three services from the GitHub repository (**+ New → GitHub Repo**), each with the root directory left
empty (the Dockerfiles build from the repository root).

| Service | Builder setting | Watch paths | Start command | Pre-deploy command | Health check | Networking |
|---------|-----------------|-------------|---------------|--------------------|--------------|------------|
| `worker` | variable `RAILWAY_DOCKERFILE_PATH=deploy/images/release.Dockerfile` | `api/**`, `admin/prisma/**`, `packages/**`, `deploy/images/**`, `pnpm-lock.yaml` | image default (`node dist/jobs/worker.js`) | `loomwork-release migrate` | none | no domain |
| `api` | `RAILWAY_DOCKERFILE_PATH=api/Dockerfile` | `api/**`, `packages/client/**`, `packages/forms/**`, `packages/mcp/**`, `pnpm-lock.yaml` | image default (`node dist/index.js`) | none (the worker migrates) | `/health` | custom domain `api.loomwork.link`, port 3800 |
| `admin` | `RAILWAY_DOCKERFILE_PATH=admin/Dockerfile` | `admin/**`, `packages/forms/**`, `pnpm-lock.yaml` | image default (`node admin/server.js`) | none (the worker migrates) | `/login` | custom domain `cms.loomwork.link`, port 3801 |

Set every service's restart policy to **On failure**. Fill in the variables from the
[variable reference](#variable-reference) before the first deploy.

Deploy order: **worker** first (its pre-deploy migration creates the schema in `cms_content` and `cms_admin`), then
**api**, then **admin**.

Custom domains for `api` and `admin` go in now, not with the sites, because `NEXT_PUBLIC_APP_URL` is compiled into
the Admin UI build and provisioning talks to `https://api.loomwork.link`: in each service **Settings → Networking →
Custom Domain**, enter the host, then add the CNAME Railway shows to Cloudflare (see
[step 6](#6-dns-and-cloudflare)). Redeploy `admin` whenever `NEXT_PUBLIC_APP_URL` changes.

**Protecting `/metrics` and `/v2/internal/*`.** api.loomwork.link is a DNS-only CNAME to Railway (not behind
Cloudflare), so a Cloudflare WAF rule cannot protect it. Use the application controls instead:

- `/v2/internal/*` refuses every request that does not carry the shared `PROVISIONING_SECRET`. Keep that secret
  strong and rotate it if it may have leaked. `pnpm showcase:provision` and `showcase:reset` from your laptop
  need it; nothing public should.
- Set `METRICS_TOKEN` (shared variable, `openssl rand -hex 32`) on `api` and `worker`. With a token set,
  `/metrics` requires `Authorization: Bearer <token>`. With no token in production, `/metrics` returns 404.
- Do **not** set `ALLOW_INSECURE_DEFAULT_SECRETS` on this deployment.

## 3. Bootstrap

Creates the first super admin (idempotent). Either:

- **Service (spec 058's `bootstrap`)**: a service from the repository with
  `RAILWAY_DOCKERFILE_PATH=deploy/images/release.Dockerfile`, custom start command `loomwork-release bootstrap`,
  restart policy **Never**, no domain, and the bootstrap variables from the reference. Deploy it once after `api`
  is healthy, read its deploy logs, then delete the service.
- **Or the worker's shell**: `railway ssh --service worker`, then `loomwork-release bootstrap` (the worker carries
  the same variables).

Set `LOOMWORK_ADMIN_PASSWORD` (a secret you choose, 12+ characters) so nothing is printed; without it a password is
generated and printed once into the deploy logs, which Railway keeps. `LOOMWORK_DEMO_TENANT=false`: provisioning
creates the showcase tenants.

## 4. Provisioning

`pnpm showcase:provision` (root script; implemented by `pnpm --filter admin showcase:provision`) is idempotent. It
creates the eight tenants (the optional ones only when their sample packages exist), imports each sample into its
tenant's Production environment, sets `base_url`, form notifications (`info@loomwork.link`), commerce test-only and
the 7-day demo retention, creates one read key per site and the revalidation webhooks, and creates the visitor
`demo@loomwork.link` (Viewer on the demo tenants, `isDemoVisitor`).

Run it from your laptop, against production, after `api` and `admin` are healthy and bootstrap has run:

```bash
pnpm samples:build
# Values from Railway (Postgres → Variables → DATABASE_PUBLIC_URL, with /railway replaced by /cms_admin;
# the shared secrets). Type them into the shell; don't save them in a file in the repository.
export DATABASE_URL='postgresql://...@<proxy host>:<port>/cms_admin'   # the Admin DB, through the TCP proxy
export CMS_API_URL='https://api.loomwork.link'
export PROVISIONING_SECRET='...'
export KEY_ENCRYPTION_SECRET='...'
export SHOWCASE_VISITOR_PASSWORD='...'                              # the published visitor password
pnpm showcase:provision
```

It writes **`.showcase/railway-vars.env`** (git-ignored, never printed): one block per Railway service (`website`,
`site-coffee`, …) with that site's `LOOMWORK_READ_TOKEN`, `LOOMWORK_WEBHOOK_SECRET` and the other per-site values.
Apply each block to its service, either in the dashboard (service → **Variables → Raw Editor**, paste the block) or
with the CLI:

```bash
railway variables --service site-coffee --set "LOOMWORK_READ_TOKEN=..." --set "LOOMWORK_WEBHOOK_SECRET=..."
```

(The CLI form puts the values in your shell history; the Raw Editor does not.) Delete the file, or keep it only in a
password manager, once the variables are set. `SHOWCASE_VISITOR_PASSWORD` is used only here: no Railway service
needs it.

Re-running provisioning is safe; it keeps existing keys and secrets. To put the demo content back, see
[demo reset](#demo-reset).

Content already in a Production environment is kept on later runs. To ship new **www** content from
`samples/loomwork-site` (new pages, section types, the product videos) without replacing the tenant's content, merge
it:

```bash
pnpm samples:build loomwork-site
pnpm showcase:provision --merge --only loomwork-site
```

`--merge` runs a dry run, then imports in merge mode: page types and collections are updated, pages, posts and
collection items are created or get a new version (items matched by their `slug`), forms get a new version, site
settings from the package are merged (the base URL is kept), and nothing is deleted. Media files already in the
environment (same name and size) are reused rather than uploaded again. Edits made in the CMS to the same pages or
items are superseded by the package's version (still in their version history). `--reimport` instead replaces the
environment with the package.

## 5. Sites

One service per site, each from the GitHub repository with the root directory empty and **Settings →
Config-as-code** pointing at the starter's `railway.json` (Dockerfile, watch paths, health check and restart policy
come from it):

| Service | Config file | Notes |
|---------|-------------|-------|
| `website` | `/website/railway.json` (see [the website service](#what-gets-deployed)) | not a demo: `LOOMWORK_DEMO` unset |
| `site-coffee` | `/starters/nextjs/railway.json` | `LOOMWORK_MEDIA_ORIGINS=https://media.loomwork.link`; `LOOMWORK_PRERENDER=false` |
| `site-travel` | `/starters/astro/railway.json` | `LOOMWORK_MEDIA_ORIGINS=https://media.loomwork.link` |
| `site-restaurant` | `/starters/nuxt/railway.json` | |
| `site-saas` | `/starters/sveltekit/railway.json` | |
| `site-agency` | `/starters/aspnetcore/railway.json` | `PORT=8080` |
| `site-dj` | `/starters/sveltekit/railway.json` | same image as `site-saas`, its own tenant and key |
| `site-launch` | `/starters/astro/railway.json` | same image as `site-travel`, its own tenant and key |

Variables per site: see [sites](#sites-every-site-service). Add each custom domain in **Settings → Networking**
(target port: the starter's `PORT`), then the DNS record (step 6). The revalidation webhooks were created by
provisioning; they start working once the site answers on its host.

## 6. DNS and Cloudflare

Zone `loomwork.link`. **Only the apex is behind Cloudflare.** `api`, `cms`, `www`, the demo hosts and `media` are
direct CNAMEs to Railway (or R2) with the orange cloud **off** (DNS only). A Cloudflare WAF or proxy rule cannot
protect those hosts; the application settings in [step 2](#2-api-worker-and-admin-ui) and the variable reference
do.

| Record | Type | Target | Proxy |
|--------|------|--------|-------|
| `www` | CNAME | the target Railway shows for `website` (`*.up.railway.app`) | DNS only |
| `api` | CNAME | Railway target for `api` | DNS only |
| `cms` | CNAME | Railway target for `admin` | DNS only |
| `coffee`, `travel`, `restaurant`, `saas`, `agency`, `dj`, `launch` | CNAME | each site service's Railway target | DNS only |
| `media` | (created by R2's custom domain) | `loomwork-media` | proxied (R2) |
| `@` (apex) | A `192.0.2.1` (placeholder; the redirect rule answers) | | proxied |
| `_railway-verify.*` | TXT | if Railway asks for domain verification | DNS only |

- **SSL/TLS**: Railway issues its own certificate per custom domain (DNS-only hosts). For the apex (proxied),
  Cloudflare SSL/TLS → Overview → **Full (strict)** once Railway has a certificate on www.
- **Apex redirect** (Rules → Redirect Rules → Create, "Redirect from root to WWW" template or by hand): when
  `http.host eq "loomwork.link"`, dynamic target `concat("https://www.loomwork.link", http.request.uri.path)`,
  status **301**, **preserve query string** on. `pnpm showcase:check` requests `http://loomwork.link/x?…` and accepts
  one extra 301 to `https://loomwork.link/…` first (Always Use HTTPS).
- **Turnstile**: the existing widget's hostname list includes `loomwork.link` (Turnstile → widget → Hostnames), which
  covers its subdomains. Its site key goes to the sites (`TURNSTILE_SITE_KEY`) and its secret to the API
  (`TURNSTILE_SECRET_KEY`).
- **Proxy hops**: a request reaches a Railway service through two hops (Railway's edge, then its gateway), so
  `TRUST_PROXY=2` on the API and `LOOMWORK_TRUSTED_PROXY_HOPS=2` on the sites. Measured on this deployment: with
  `1`, the audit log recorded a Railway proxy address for every caller. Site servers send
  `X-Loomwork-Visitor-IP` from the `X-Forwarded-For` entry that many hops from the right. Leave `LOOMWORK_TRUST_CF_CONNECTING_IP` unset (the demo hosts are
  not behind Cloudflare). Check after launch that the audit log shows visitors' addresses, not Railway's.
  For the Admin UI's preview page (spec 083) set `ADMIN_TRUSTED_PROXY_HOPS` on `admin` the same way: `2` (Railway's
  edge and its gateway), `3` if cms.loomwork.link is proxied by Cloudflare. **Not set yet**: until it is, reviewers of
  preview links share one rate limit, which is safe but can turn one reviewer's wrong passwords into a wait for all.

## 7. Checks

```bash
pnpm showcase:check                  # every host: health, TLS, demo banner, robots, sitemap, apex redirect
pnpm showcase:check --skip-optional  # leave out optional demo tenants not deployed yet
SHOWCASE_ONLY=api.loomwork.link,site-coffee pnpm showcase:check
```

With keys, it also submits the contact form and starts a test-mode checkout session. Use read keys of an
environment you don't mind receiving test entries (they are purged after 7 days on demo tenants):

| Variable | Value |
|----------|-------|
| `SHOWCASE_CHECK_FORM_KEY` | a read key, e.g. coffee's `LOOMWORK_READ_TOKEN` |
| `SHOWCASE_CHECK_COMMERCE_KEY` | a read key of a commerce-enabled demo environment |
| `SHOWCASE_CHECK_SKU` | optional: the sku to buy (default: first in-stock product) |
| `SHOWCASE_CHECK_PROVIDER` | optional: `stripe`, `paypal`, `shopify` or `amazon_pay` (default: first enabled) |
| `SHOWCASE_CHECK_TURNSTILE_TOKEN` | optional; with Turnstile enforced, the form check reports "Turnstile rejected the unattended submission", which counts as a pass (the key and route work) |

Output is a host × check table (`--json` for machine output); keys are redacted and the exit code is 1 on any
failure. Each form check also sends a notification email to `info@loomwork.link`.

## Operations

### Backups

- **Railway Postgres backups**: scheduled volume snapshots of both databases (step 1). Restore from the Postgres
  service's Backups tab; it restores the whole volume (both databases).
- **Nightly package backups**: the worker's `backups:nightly` job (02:30 UTC) exports every environment with its
  media to `loomwork-backups` as `<tenant>/<environment>/<date>.loomwork.json.gz` and deletes those older than
  `BACKUP_RETENTION_DAYS` (30). Owners and super admins list and restore them (dry run first) in the Admin UI under
  Backups.
- Keep a copy of the shared secrets in a password manager. A database restore without the same
  `KEY_ENCRYPTION_SECRET` and `COMMERCE_SECRET_KEY` cannot read stored API keys or payment credentials.

### Demo reset

Manual only:

```bash
pnpm showcase:reset              # every demo set
pnpm showcase:reset harbor-table # one set (the manifest's "set" name)
```

It re-imports the sample package(s) into the demo tenants (replace mode) and keeps keys, webhooks and settings. A
backup with the media is made in each environment first (Admin UI, Backups): a replace deletes what the package does
not hold. `pnpm showcase:reset loomwork-site --own-site` does the same for the site of the installation itself. It
needs the same environment as provisioning (`DATABASE_URL` through the TCP proxy, `CMS_API_URL`,
`PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`).

### Audit log pruning (`audit-prune`)

The worker prunes API audit events itself. For the Admin audit log add a cron service:

| Setting | Value |
|---------|-------|
| Source | the repository, `RAILWAY_DOCKERFILE_PATH=deploy/images/release.Dockerfile` |
| Custom start command | `sh -c 'cd /repo && DATABASE_URL="$ADMIN_DATABASE_URL" pnpm --filter admin audit:prune'` |
| Cron schedule | `45 3 * * *` (daily, UTC) |
| Restart policy | Never |
| Variables | `ADMIN_DATABASE_URL` = the `cms_admin` URL; optional `AUDIT_RETENTION_UNSCOPED` |

### Upgrades and rollback

- Railway redeploys a service when a push touches its watch paths. For releases with migrations, deploy `worker`
  first (it migrates), then `api` and `admin`; turn on "Wait for CI" or deploy those two by hand.
- **Rollback**: service → Deployments → a previous deployment → **Redeploy**. Code rolls back; migrations do not.
  Check that the previous API and Admin UI work on the newer schema (additive migrations do); if not, restore the
  Postgres backup taken before the release.
- Site rollbacks are independent of the CMS: redeploy the site's previous deployment.
- A broken demo's content: `pnpm showcase:reset <set>`.

## Variable reference

Public values can be typed as shown. **Secret** values are entered by Brent in the Railway dashboard (shared
variables or the service's Variables tab) and never committed, printed or pasted elsewhere. `${{…}}` are Railway
reference variables.

### api

| Variable | Value | Secret |
|----------|-------|--------|
| `NODE_ENV` | `production` | |
| `LOG_LEVEL` | `info` | |
| `API_HOST` | `::` (Railway's private network is IPv6) | |
| `API_PORT` | `3800` | |
| `DATABASE_URL` | `CONTENT_DB` (see Postgres) | secret (reference) |
| `REDIS_URL` | `${{Valkey.REDIS_URL}}` | secret (reference) |
| `JWT_SECRET` | `${{shared.JWT_SECRET}}` | secret |
| `PROVISIONING_SECRET` | `${{shared.PROVISIONING_SECRET}}` | secret |
| `COMMERCE_SECRET_KEY` | `${{shared.COMMERCE_SECRET_KEY}}` | secret |
| `COMMERCE_TEST_ONLY` | `true` (refuses live payment modes and keys) | |
| `MCP_ENABLED` | `true` (MCP at api.loomwork.link/mcp; read tools for read keys) | |
| `API_PUBLIC_URL` | `https://api.loomwork.link` | |
| `ADMIN_PUBLIC_URL` | `https://cms.loomwork.link` | |
| `PREVIEW_BASE_URL` | `https://api.loomwork.link/preview` | **remove** when spec 083 step 3 is deployed: preview links then open on `https://cms.loomwork.link/preview/<token>` (the Admin UI's preview page); while it is set they open the API's JSON |
| `CORS_ORIGINS` | `https://cms.loomwork.link` | |
| `TRUST_PROXY` | `2` (Railway's edge and gateway; api is DNS-only, not behind Cloudflare) | |
| `LEGACY_ADMIN_AUTH` | `false` | |
| `METRICS_TOKEN` | generated (`openssl rand -hex 32`); `/metrics` needs `Authorization: Bearer <token>` | secret |
| `OUTBOUND_ALLOWED_HOSTS` | leave empty while revalidation webhooks use the public `https://<host>/api/revalidate` URLs. If you point webhooks at private `*.railway.internal` hosts instead, set this to `.railway.internal` (or the specific service host names) **before** deploying the outbound guard | |
| `WEBHOOK_ALLOWED_HOSTS` | `.loomwork.link` (every site's revalidation webhook is under it) | |
| `VISITOR_IP_TRUSTED_PROXIES` | `private`, once every site has `LOOMWORK_API_INTERNAL_URL` set: only callers on the private network (the site servers) may then tell the API a visitor's address | |
| `STORAGE_DRIVER` | `s3` | |
| `S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` | |
| `S3_REGION` | `auto` | |
| `S3_BUCKET` | `loomwork-media` | |
| `S3_PUBLIC_URL` | `https://media.loomwork.link`. Set it on `admin` as well as `api` and `worker`: the Admin UI's Content-Security-Policy is fixed when its image is built, and without it media shows as broken images | |
| `S3_ACCESS_KEY_ID` | media R2 token | secret |
| `S3_SECRET_ACCESS_KEY` | media R2 token | secret |
| `RESEND_API_KEY` | Resend key (sending domain updates.brentferree.com) | secret |
| `FORMS_FROM` | `Loomwork Forms <forms@updates.brentferree.com>` | |
| `FORMS_NOTIFY_TO` | `info@loomwork.link` | |
| `TURNSTILE_SECRET_KEY` | Turnstile widget secret | secret |
| `IMPORT_MAX_BYTES` | optional; default 64 MiB (`67108864`) | |
| `BACKUP_S3_ENDPOINT` | `https://<account-id>.r2.cloudflarestorage.com` | |
| `BACKUP_S3_BUCKET` | `loomwork-backups` | |
| `BACKUP_S3_REGION` | `auto` | |
| `BACKUP_S3_ACCESS_KEY_ID` | backups R2 token | secret |
| `BACKUP_S3_SECRET_ACCESS_KEY` | backups R2 token | secret |
| `BACKUP_RETENTION_DAYS` | `30` | |
| `AUDIT_RETENTION_UNSCOPED` | optional, e.g. `90d` | |

### worker

Everything from **api** (reference them, e.g. `${{api.S3_BUCKET}}`, or the shared variables), plus:

| Variable | Value | Secret |
|----------|-------|--------|
| `RAILWAY_DOCKERFILE_PATH` | `deploy/images/release.Dockerfile` | |
| `ADMIN_DATABASE_URL` | `ADMIN_DB` (needed by `loomwork-release migrate`) | secret (reference) |

For `loomwork-release bootstrap` from the worker's shell, also the bootstrap variables below.

### admin

| Variable | Value | Secret |
|----------|-------|--------|
| `NODE_ENV` | `production` | |
| `PORT` | `3801` | |
| `DATABASE_URL` | `ADMIN_DB` | secret (reference) |
| `CMS_API_URL` | `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:3800` (private network) | |
| `NEXT_PUBLIC_APP_URL` | `https://cms.loomwork.link` (**build time**: compiled into the browser bundle; Railway passes it to the Dockerfile `ARG`; redeploy after changing it) | |
| `BETTER_AUTH_URL` | `https://cms.loomwork.link` | |
| `ADMIN_PUBLIC_URL` | `https://cms.loomwork.link` | |
| `BETTER_AUTH_SECRET` | `${{shared.BETTER_AUTH_SECRET}}` | secret |
| `PROVISIONING_SECRET` | `${{shared.PROVISIONING_SECRET}}` | secret |
| `KEY_ENCRYPTION_SECRET` | `${{shared.KEY_ENCRYPTION_SECRET}}` | secret |
| `ADMIN_SIGNUP` | `invite` (invitation-only; do not set `open` on the live site) | |
| `ENABLE_GOOGLE_AUTH` | `true` once the client exists, else `false` | |
| `GOOGLE_CLIENT_ID` | Google OAuth client (redirect URI `https://cms.loomwork.link/api/auth/callback/google`) | |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client | secret |
| `SAMPLES_INDEX_URL` | `https://www.loomwork.link/samples/index.json` (the default) | |
| `SAMPLES_DIR` | unset in production (offline installs only) | |
| `RESEND_API_KEY` | `${{api.RESEND_API_KEY}}` (or a separate Resend key with sending access). **Required** for password reset, email verification and invitations | secret |
| `EMAIL_FROM` | `Loomwork <no-reply@updates.brentferree.com>`: any sender on a domain verified in Resend (the API's `FORMS_FROM` domain already is). **Required** with the key | |
| `EMAIL_PROVIDER` | not needed (ignored once the key and sender are set) | |

Without `RESEND_API_KEY` and `EMAIL_FROM` the Admin UI sends no email: forgot-password answers as usual but nothing
arrives, and the log only says `[email] Email is not configured` (it never prints reset links). Failed sends are logged
with the Resend status (`[email] password_reset email to a***@example.com failed: Resend returned 403 …`) and recorded
in the audit log as `email.send_failed`. A `403` usually means the `EMAIL_FROM` domain isn't verified in Resend.

Nightly backups are run by the worker and api (`BACKUP_S3_*` there); the Admin UI lists and restores them through
the API.

### bootstrap (one-off service, or the worker's shell)

| Variable | Value | Secret |
|----------|-------|--------|
| `DATABASE_URL` | `CONTENT_DB` | secret (reference) |
| `ADMIN_DATABASE_URL` | `ADMIN_DB` | secret (reference) |
| `CMS_API_URL` | `http://${{api.RAILWAY_PRIVATE_DOMAIN}}:3800` | |
| `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`, `ADMIN_PUBLIC_URL` | `https://cms.loomwork.link` | |
| `BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET` | shared variables | secret |
| `LOOMWORK_ADMIN_EMAIL` | your sign-in email | |
| `LOOMWORK_ADMIN_PASSWORD` | 12+ characters | secret |
| `LOOMWORK_DEMO_TENANT` | `false` | |

### Provisioning (your laptop only, never a Railway service)

`DATABASE_URL` (Admin DB through the TCP proxy), `CMS_API_URL=https://api.loomwork.link`, `PROVISIONING_SECRET`,
`KEY_ENCRYPTION_SECRET`, `SHOWCASE_VISITOR_PASSWORD` (all secret except the URL).

### Sites (every site service)

From `.showcase/railway-vars.env` (written by provisioning) unless a value is given:

| Variable | Value | Secret |
|----------|-------|--------|
| `LOOMWORK_API_URL` | `https://api.loomwork.link` | |
| `LOOMWORK_API_INTERNAL_URL` | `http://api.railway.internal:3800`: the running site calls the API over the private network. The image build still uses `LOOMWORK_API_URL` (Railway's private network is not reachable during a build) | |
| `LOOMWORK_READ_TOKEN` | the site's read key (from `.showcase/railway-vars.env`) | secret |
| `LOOMWORK_WEBHOOK_SECRET` | from `.showcase/railway-vars.env` (matches the revalidation webhook) | secret |
| `LOOMWORK_PREVIEW_SECRET` | `openssl rand -hex 32` (or from the file, when provisioning writes it) | secret |
| `SITE_URL` | `https://<host>`, e.g. `https://coffee.loomwork.link` | |
| `LOOMWORK_SITE_ID` | the manifest's `site_id`: `www`, `coffee`, `travel`, `restaurant`, `saas`, `agency`, `dj`, `launch` | |
| `LOOMWORK_DEMO` | `true` on the seven demos; unset on `website` | |
| `TURNSTILE_SITE_KEY` | Turnstile widget site key (public by design) | |
| `POSTHOG_KEY` | PostHog project key (`phc_…`, public by design) | |
| `POSTHOG_HOST` | `https://us.i.posthog.com` | |
| `LOOMWORK_TRUSTED_PROXY_HOPS` | `2` (Railway's edge and gateway) | |
| `LOOMWORK_TRUST_CF_CONNECTING_IP` | leave unset / `false` (demo hosts are not behind Cloudflare) | |

The sites run posthog-js in its cookieless mode (`cookieless_mode: 'always'`). The PostHog project must have Settings → Web analytics → Cookieless tracking turned on, or PostHog drops the events.

Per starter (see [starters.md](starters.md)): Next.js `LOOMWORK_MEDIA_ORIGINS`, `LOOMWORK_PRERENDER`; Astro
`LOOMWORK_MEDIA_ORIGINS`, `LOOMWORK_CACHE_TTL`; Nuxt and SvelteKit `LOOMWORK_MEDIA_ORIGIN` (singular); ASP.NET
Core `PORT=8080`. The Next.js and Astro Dockerfiles also
read the API variables at build time (declared `ARG`s), so set them before the first build.

## Deploying the security hardening release

Do this before deploying the release that adds the startup secret guard, invite-only Admin sign-up, the outbound
URL guard, `METRICS_TOKEN` and the visitor-IP header.

### Before the deploy

- [ ] Confirm every shared secret (`JWT_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`,
      `BETTER_AUTH_SECRET`, `COMMERCE_SECRET_KEY`) is a real generated value, not a development default. Do **not**
      set `ALLOW_INSECURE_DEFAULT_SECRETS`.
- [ ] Set `METRICS_TOKEN` on `api` and `worker` (or accept that `/metrics` returns 404).
- [ ] Set `ADMIN_SIGNUP=invite` on `admin` (the default once the release ships; set it explicitly so an old
      service variable cannot leave sign-up open).
- [ ] Leave `LEGACY_ADMIN_AUTH` unset or `false` on `api` and `worker`.
- [ ] Leave `OUTBOUND_ALLOWED_HOSTS` empty while revalidation webhooks use the public site hosts. If any webhook
      or media-from-URL call targets a private Railway host, set the narrowest allow list (for example
      `.railway.internal`) first, or those deliveries will fail after the deploy.
- [ ] Set `TRUST_PROXY=2` on `api` and `worker` (Railway's edge and gateway).
- [ ] On every site service, set `LOOMWORK_TRUSTED_PROXY_HOPS=2` and leave `LOOMWORK_TRUST_CF_CONNECTING_IP` off.
- [ ] Have a working invite flow (Resend configured) or an existing super admin; new public sign-ups will stop.

### What changes in behaviour

- Admin UI sign-up becomes invitation-only.
- Legacy `/v2/admin/auth/*` login and JWT acceptance stay off (and `POST /v2/admin/auth/register` is removed).
- `/metrics` returns 404 without `METRICS_TOKEN`, or requires `Authorization: Bearer <token>` when it is set.
- Workflow, bulk and preview-link API routes are registered and authenticated (spec 051); the worker runs bulk operations. Email-gated preview links need `RESEND_API_KEY` and `FORMS_FROM` on the API.
- The API refuses webhook and media-from-URL requests to private addresses unless the host is listed in
  `OUTBOUND_ALLOWED_HOSTS`.
- Site servers send `X-Loomwork-Visitor-IP` on visitor-facing API calls; per-visitor form and commerce limits
  prefer that header.

### After the deploy

- [ ] `curl -i https://api.loomwork.link/metrics` → 404 (or 401 without the bearer token when `METRICS_TOKEN` is set).
- [ ] `curl -i https://api.loomwork.link/v2/internal/organizations/x` → 401 without the provisioning secret.
- [ ] Sign-up page on cms.loomwork.link rejects an unsolicited registration; an invite still works.
- [ ] Edit a page on a demo site (or run a content change that fires revalidation) and confirm the site updates.
- [ ] Submit a contact form and a test checkout; confirm they are rate-limited per visitor and land in the Admin UI.
- [ ] Audit log shows visitor IPs, not Railway's.

## Lighthouse

`pnpm showcase:lighthouse --local` (with `SHOWCASE_LOCAL_PORTS` if you moved ports) runs Lighthouse on every
site's home page at mobile and desktop settings against the local showcase; `pnpm showcase:lighthouse` does the
same against the public hosts after deployment. Reports go to `.showcase/lighthouse/<date>/`. Local runs are over
plain HTTP with no CDN, so compare performance on the deployed sites.
