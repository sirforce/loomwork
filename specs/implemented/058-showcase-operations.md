# 058: Showcase operations: one CMS for loomwork.link and five demos

Status: planned for 1.0 (December 2026). Builds on spec 052, which covers the launch and the live demos.

## Decisions (Brent, 17 Dec 2026)

| Topic | Decision |
|---|---|
| Hosting | One Railway project, `loomwork`, with a production environment only. |
| Tenancy | One tenant per site, six in all: **Loomwork** (www) and **Ember & Oak**, **Wayfarer Journal**, **Harbor Table**, **Relay** and **Northlight Studio**. Each site reads its tenant's Production environment with its own read key. |
| Trying the CMS | A published, read-only visitor login (Viewer on the five demo tenants only, never on Loomwork). |
| Demo privacy | Visitors see personal data in form entries, orders and the audit log masked. Demo-tenant submissions and test orders are purged after 7 days. |
| Samples for implementors | A "Sample content" gallery in the Admin UI, plus public downloads from www.loomwork.link/samples and GitHub releases. |
| Backups | Nightly Loomwork package backups of every environment to a private R2 bucket, kept 30 days, plus Railway's Postgres backups. |
| Demo reset | Manual: `pnpm showcase:reset [set]`. |

## Hosts

| Host | Railway service | Source |
|---|---|---|
| www.loomwork.link | `website` | `website/` (Astro, Node server), with content from the Loomwork tenant |
| loomwork.link | none | A Cloudflare redirect rule (301 to www, keeping the path) |
| api.loomwork.link | `api` | `api/Dockerfile` (runtime) |
| cms.loomwork.link | `admin` | `admin/Dockerfile` (runtime) |
| coffee / travel / restaurant / saas / agency | `site-coffee` … `site-agency` | `starters/{nextjs,astro,nuxt,sveltekit,aspnetcore}` |
| media.loomwork.link | none | Cloudflare R2 public bucket `loomwork-media` |

Internal services:
- `worker` (the API image, worker command);
- Postgres (databases `cms_content` and `cms_admin`) and Valkey;
- `migrate`: the content and admin migrations, run as a pre-deploy command on `api` and `admin`;
- `bootstrap` (one-off);
- `audit-prune`: a Railway cron service running `pnpm --filter admin audit:prune` daily;
- the private R2 bucket `loomwork-backups`.

## 1. Provisioning: `pnpm showcase:provision`

`scripts/showcase/provision.ts` is idempotent. It runs against the deployed Admin and API with the super admin
session or the provisioning secret. Never commit or print its output secrets.

1. It creates the six tenants with branding from each sample's brand colours and logo, and provisions their
   Development, Staging and Production environments.
2. It imports each sample package into its tenant's Production environment (replace mode, after a dry run), and
   the website package (`samples/loomwork-site`, spec 052 §4) into Loomwork's Production environment.
3. It sets each environment's site settings:
   - `base_url` for its host;
   - `forms.notify_to = info@loomwork.link`;
   - commerce test-only, with the providers enabled when credentials exist;
   - retention (section 3) on the demo tenants.
4. It creates a read key per site and the revalidation webhooks (each environment to its site's `/api/revalidate`
   endpoint, with that site's secret). Keys and secrets are written to a gitignored `.showcase/railway-vars.env`,
   one block per Railway service, for Brent to paste or apply with `railway variables`, and never printed.
5. It creates the visitor user (`demo@loomwork.link`, password from `SHOWCASE_VISITOR_PASSWORD`) with the Viewer
   role on the five demo tenants and `isDemoVisitor = true`.

`pnpm showcase:reset [set]` re-imports one or all sample packages into the demo tenants (replace), keeping keys,
webhooks and settings.

## 2. Visitor login and masking

- A user flag `isDemoVisitor` (Admin database), set only by provisioning or a super admin.
- **Masking:** for demo visitors, the Admin proxies (forms, commerce, audit, cms) ask the API for masked
  responses. Masking runs on the server, so unmasked data never reaches the browser. Text answers become
  "[hidden in the demo]".
  - The API honours the `X-Loomwork-Mask-Personal-Data: true` header, which only the Admin proxy sends.
  - Names keep their first letters: "A••• L•••".
  - Emails keep their first letters: "a•••@e•••.com".
  - Phone numbers keep their last 2 digits.
- **Blocked for visitors:** exports (CSV, JSON, packages), API keys, settings writes, credentials, webhooks,
  backups and anything else a Viewer can't do. Viewer rules already block writes, and the API key screens are
  hidden.
- **Banner:** the Admin UI shows "You're signed in to the read-only demo. Personal data is masked." for visitors.
- **Website:** "Try the CMS" on www.loomwork.link shows the visitor credentials and a link to cms.loomwork.link.
- **Rate limits:** visitor sign-ins are rate-limited by IP; the account can't change its password or profile.

## 3. Demo retention

- **Setting:** per-environment `settings.retention`, with `form_submissions_days` and `test_orders_days` (null
  means keep).
- **Job:** a daily job in the API worker deletes older submissions (and their events, files and drafts) and test
  orders, and records `retention.pruned` in the audit log.
- **Demos:** the demo tenants are set to 7 days. Privacy pages on the demos say so.

## 4. Sample gallery and downloads

- **Downloads:** website builds copy `samples/dist/*.loomwork.json` and a generated `index.json` (name, sample
  set, description, starter, counts, size, preview image, sha256) to `/samples/`.
- **GitHub releases:** a CI job attaches the packages to each release.
- **Admin, Settings → Sample content:** cards from `SAMPLES_INDEX_URL` (default
  `https://www.loomwork.link/samples/index.json`) or a local folder (`SAMPLES_DIR`, for offline installs and the
  demo stack). The flow is:
  1. pick a sample and a target environment;
  2. a dry-run report;
  3. import (merge or replace).
  The Admin server streams the package to the API's import endpoint, checking the sha256. Only Admins and Owners
  can do this, and never demo visitors.
- The API import body limit fits the largest package (about 12 MB, configurable with `IMPORT_MAX_BYTES`).

## 5. Nightly backups

- **Job:** an API worker job (`backups:nightly`, 02:30 UTC) exports every environment as a package with media to
  the private bucket. The bucket uses the S3 driver with its own credentials: `BACKUP_S3_*`, a separate bucket,
  no public access.
- **Layout and retention:** files are stored as `<tenant>/<environment>/<date>.loomwork.json.gz` and kept 30 days
  (`BACKUP_RETENTION_DAYS`).
- **Admin:** Backups lists the nightly backups and restores one (dry run first), for Owners and super admins.

## 6. Railway and Cloudflare runbook (`deploy/railway/loomwork-link.md`)

- **Railway:** services, build settings (Dockerfile path, watch paths, start and pre-deploy commands, health
  checks) and every variable per service, separated into public and secret. Secrets are entered by Brent.
- **Cloudflare:**
  - DNS: a CNAME for each host to the Railway target, proxied; SSL mode Full (strict);
  - the apex redirect rule;
  - R2 buckets, with `media.` as the public bucket's custom domain;
  - Turnstile: the existing widget covers loomwork.link.
- **Other variables:**
  - PostHog: project key, `LOOMWORK_SITE_ID` per site;
  - Resend: `FORMS_FROM = Loomwork Forms <forms@updates.brentferree.com>`, `FORMS_NOTIFY_TO = info@loomwork.link`;
  - `TRUST_PROXY` for Railway's proxy hops;
  - `ADMIN_PUBLIC_URL`, `BETTER_AUTH_URL`, `CORS_ORIGINS`;
  - `COMMERCE_TEST_ONLY=true`, `MCP_ENABLED=true` (read tools for public keys).
- **Order:** infrastructure, then the API and Admin, then provisioning, then the sites, then DNS, then checks.
- **Smoke checks:** `pnpm showcase:check` checks every host for health, TLS, the demo banner, robots and sitemap,
  a contact form submission to a test key, and a test-mode checkout session.

## Tests

- Provisioning: idempotency, against the e2e stack.
- Masking: the API masks with the header and not without it; the header is ignored without the provisioning or
  write key.
- Blocks: visitor blocks in each Admin proxy.
- Retention: the prune job.
- Gallery: the index parser, sha256 mismatch rejection, and role checks.
- Backups: the job, with a mocked S3, and retention.
- Runbook check script: unit tests with mocked fetch.
