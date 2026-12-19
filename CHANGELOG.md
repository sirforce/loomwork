# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Spec Implementation Tracking

When implementing specifications:

1. **Before Implementation**: Spec files are in `specs/`
2. **During Implementation**: Follow TDD - write tests first, then implementation
3. **After Implementation**: When a spec is fully implemented and tested:
   - Update this CHANGELOG with all changes under the spec heading
   - Move the spec file to `specs/implemented/`
4. **Verification**: Run all tests to confirm implementation is complete

### Implemented Specs

**CMS API (001-018)**
- [x] **001** - Project Setup and Architecture
- [x] **002** - Database Schema
- [x] **003** - Authentication
- [x] **004** - Pages API
- [x] **005** - Collections API
- [x] **006** - Blog Posts API
- [x] **007** - Media API (R2 + Imageflow)
- [x] **008** - Webhooks
- [x] **009** - Feeds API (RSS, Atom, Sitemap)
- [x] **010** - Admin Dashboard API
- [x] **011** - Async Job Processing (BullMQ)
- [x] **012** - Localization
- [x] **013** - Version History
- [x] **014** - Content Scheduling
- [x] **015** - Content Workflow
- [x] **016** - Preview URLs
- [x] **017** - Bulk Operations
- [x] **018** - Monitoring & Observability

**Admin UI (019-032)**
- [x] **019** - Admin UI Overview
- [x] **020** - Admin UI Architecture
- [x] **021** - Multi-Tenant Schema
- [x] **022** - Admin Authentication
- [x] **023** - User Management
- [x] **024** - Tenant & Environment Management
- [x] **025** - Content Management UI
- [x] **026** - API Key Management
- [x] **027** - Audit Logging
- [x] **028** - Development Environment Setup
- [x] **029** - Theming & Branding
- [x] **030** - Deep Linking & Collaboration
- [x] **031** - Super Admin Reporting
- [x] **032** - Backup & Restore

**Cross-Cutting (033-037)**
- [x] **033** - API Documentation (OpenAPI 3.1 + Scalar)
- [x] **034** - API Key Rotation
- [x] **035** - Security & Access Control
- [x] **036** - Admin UI Guidelines
- [x] **037** - Integration Testing

**Open Source Launch (038-051)**
- [ ] **038** - Open Source Launch Roadmap (planning document; tracks the launch)
- [x] **039** - SEO, Social Sharing, Structured Data and AEO
- [x] **041** - Storage Adapters
- [x] **049** - Environment Provisioning and Content Isolation
- [x] **050** - Content Export, Backup and Restore
- [ ] **051** - Identities for Workflow, Bulk and Preview Routes
- [ ] **052** - Launch, Live Demos and a Dogfooded Website
- [x] **053** - Form Builder, Submissions Workflow and Reporting
- [ ] **054** - AI Agents and MCP for Implementors
- [ ] **055** - Implementor Tooling, Starter Features and the Conversion Site
- [x] **056** - Complete Audit Logging and Retention
- [x] **057** - Commerce: Catalog, Cart, Hosted Checkout and Orders
- [x] **058** - Showcase Operations
- [x] **059** - Showcase Demos: Event DJ and Product Launch
- [x] **060** - Site Themes
- [x] **061** - Notification Banners
- [x] **062** - Social Links and Sharing
- [x] **063** - Media Metadata and Discovery

---

## [Unreleased]

### Security

- **An unpublished post is no longer served by its address.** `GET /v2/posts/{slug}/` checked for a published
  version of the text but not the post's own status, so a post set back to draft without an edit was still
  returned to a read key. It now answers 404, like a post that does not exist. Lists, search, feeds and sitemaps
  already left such posts out; pages and collection items were not affected.




#### Launch follow-ups
- Pre-publish checks for the first npm release, and what they found:
  - **Packages are published under `@loomwork-cms`** (`@loomwork-cms/client`, `/forms`, `/mcp`, `/cli`); the `@loomwork` scope on npm belongs to another project. `create-loomwork-site` keeps its name.
  - **Fixed: `npm install` failed in every JavaScript starter.** vitest 4.1 crashes npm 10 (the npm that ships with Node 22) while it resolves peer dependencies. The starters use vitest 5; the Next.js starter also lists `vite`, which Yarn does not install as a peer.
  - **Fixed: a new project's own tests failed.** Starter tests that read this repository (its sample sets, the other starters, its Dockerfile), or use a helper that does, are no longer copied into scaffolded projects. What is copied passes: 115 to 163 tests per JavaScript kit, 125 for ASP.NET Core.
  - **Fixed: CommonJS TypeScript users got the wrong types** from `client`, `forms` and `mcp`: the `exports` map now points `require` at the `.d.cts` declarations.
  - **Fixed: `npx @loomwork-cms/mcp --help` printed nothing and waited forever.** It has `--help` and `--version`, and says so when given an argument it does not know.
  - **Security: runtime images no longer contain a package manager.** A scan of the built images reported 1 critical and 37 high advisories per Node image, 35 of them in the npm bundled with the base image. The runtime stages remove npm, npx, corepack and Yarn (the worker image pnpm too) and run `apk upgrade`; the ASP.NET image runs `apt-get upgrade`. The Dockerfiles that `create-loomwork-site` writes do the same. What remains is in operating-system packages whose fixes are not published yet.
  - **Security:** the public repository's full history was scanned for secrets: 101 pattern matches, all test placeholders or public emulator values. One hard-coded home folder path was removed from the ASP.NET starter's tests.
  - Package READMEs gained install commands and a note that 0.x versions may change; `scripts/publish-npm.sh` publishes the five packages in order (`--dry-run` to rehearse); `pnpm starters:audit` also checks that npm can install each starter.
  - Known, not fixed: the ASP.NET Core kit needs `Loomwork.Client` on NuGet, which is not published yet; Astro carries one moderate advisory (`css-what`) with no compatible fix.
- Starter kits audited as a person gets them (installed on their own, without this repository's root overrides):
  - **Security:** a project made from the **Nuxt** starter resolved a vulnerable `tar` (1 high advisory, reached through 21 dependency paths) and `minimatch` (moderate), because the patched versions were pinned only in this repository's root. The starter now carries them (`loomwork.overrides` in its `package.json`), and `create-loomwork-site` writes them into the new project as `overrides`, `resolutions` and `pnpm.overrides`, so npm, Yarn and pnpm all apply them. Next.js, SvelteKit and ASP.NET Core were clean; Astro has one moderate advisory (`css-what`, through Astro itself) with no compatible patched version yet.
  - `pnpm starters:audit` repeats the check (fails on high or critical; `--all` on any).
  - The root now also pins `minimatch` 11 for the 7 to 10 range (moderate advisories in production dependencies: 13 to 11).
- Fixed: the provider cards in Settings → Commerce listed the wrong webhook events. Stripe's card left out `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed` (payment methods that settle later, such as bank debits, were then never marked paid or failed); PayPal's, Shopify's and Amazon Pay's lists also differed from what the API handles. The cards now show the list the API sends, the built-in lists match it (a test compares them), and Stripe's card says why the two async events matter. **Endpoints set up from the old list need those events added at the provider**; "Check this address at Stripe" reports which are missing.
- Webhook addresses are checked so none is in use twice (spec 064 §7.3):
  - **Outgoing webhooks on import.** A webhook restored from a sibling environment is not switched on while another environment of the tenant still calls the same address (compared without regard to case of host, default port or a trailing slash). The preview's `options.webhooks[].in_use_by` names who calls it; the Admin shows that in place of the "switch it on" choice; the report says what to do. Provider key fields carry `in_use_by` too. Other tenants are never looked at or named.
  - **Stripe has to know the environment's address.** `POST /v2/admin/commerce/providers/:provider/webhook-check/` asks Stripe for its webhook endpoints and answers `registered`, `missing_events`, `disabled`, `not_registered`, `other_environment`, `unknown` or `unsupported`. Switching Stripe on is refused (`422 WEBHOOK_NOT_REGISTERED`) while the account has no endpoint for this environment, has it switched off, or only sends to another environment. What cannot be checked does not block. The last result is kept as `webhook_check` in the provider's settings and shown on its card, with a "Check this address at Stripe" button.
  - **After a Stripe key is copied by an import**, the same check runs and its result is in the report's `to_finish`.
- Spec 064, step 3 part two (choosing what crosses into another environment):
  - **Per-item opt-ins.** A Replace import of a backup from another environment of the same tenant previews `options`: each webhook (switch on; copy its signing secret), each payment provider key field, orders as marked copies, and form submissions. Nothing crosses unless it is sent in `opt_in`; the Admin UI's Import card shows each as a tick box with its own warning and asks for a new preview when the choices change. `opted` in the report and the audit entry list what was carried over.
  - **Provider keys** are copied one field at a time into the target's own settings, never switch the provider on, and are refused when they do not fit (another mode; a live key on a test-only installation). A provider's own webhook signing secret is never copied.
  - **Orders cross only as marked copies**: imported, in test mode, without a provider reference. They cannot change status, be fulfilled or fire a webhook (`imported: true` on the order; the Admin shows "Imported copy" and locks fulfilment). Orders and form submissions are never copied twice.
  - **Siblings are recognised** (`relation: "tenant"`) by the tenant and installation recorded in the package and on the target. The Admin UI vouches for an environment's tenant with a signed header (`X-Loomwork-Tenant`, HMAC with `PROVISIONING_SECRET`, bound to the environment); the API remembers it (`Organization.tenantExternalId`). Between tenants or installations (`other`) personal data and secrets never cross, whatever is asked.
- Spec 064, granular restore and nightly encryption:
  - **Restore single items.** "Restore items…" beside each backup and nightly backup opens a browser built for large backups: one kind at a time with counts, server-side search, a filter on how each item compares with the environment now (not here, different, same), 50 rows a page, "select all that match", a selection kept across kinds and pages, then preview and restore. Nothing is deleted; a different item gets a new version; what an item needs (type, collection, author, taxonomy, media) comes with it.
  - API: `GET /v2/admin/backups/:id/contents/`, `GET /v2/admin/backups/nightly/:date/contents/` and `POST /v2/admin/contents/` (a package file) list items with `kind`, `q`, `state`, `offset`, `limit`, `selectors_only`; restore and import take `items` (selectors, up to 5,000), always as a merge.
  - An item restored into the environment it came from keeps its collection item number when that number is free.
  - **Nightly backups with personal data and secrets (step 4).** An owner sets a backup password once per tenant (Settings → Backups → Nightly backups), typed twice, with a hint, behind the warning that a lost password cannot be recovered. The API derives an X25519 key pair from it and keeps only the public half; each night's orders, form submissions and secrets are encrypted to it with a one-time key. Restoring them asks for the password. Without a backup password nightly backups hold neither. A new password applies from then on; older backups name the key they were made for.
  - Internal: `PUT`/`DELETE /v2/internal/organizations/:externalId/backup-key`; Admin `GET`/`PUT`/`DELETE /api/tenants/:tenantId/backup-password` (owners and super admins; audited without the password or hint).
- Admin UI: the browser tab title names the area, the environment and the tenant, e.g. `SEO | Production | Ember & Oak | Loomwork`, and follows navigation and tenant or environment switches. Super admin pages read `All Tenants | Super Admin | Loomwork`.
- Spec 064, step 3 (encrypted backups of personal data and secrets):
  - **Backup levels.** `level: "personal"` adds orders, form submissions and form statistics; `level: "everything"` also webhook signing secrets and payment providers' stored keys. Both are written **encrypted only** and need a `password` (at least 12 characters) and take an optional `hint`. `POST /v2/admin/backups/` and `POST /v2/admin/export/` (with `complete: true`) take them; the Admin UI's Backups page has the choice, the password typed twice, the hint, and the warning that a lost password cannot be recovered.
  - **The password is never stored**, logged or audited: scrypt (N=2^17) derives an AES-256-GCM key for that request only. The hint is stored unencrypted and may not contain the password. Encrypted sections have checksums over the ciphertext, so Verify needs no password.
  - **Restore** takes `password`. Without it the encrypted sections are skipped and the rest is restored (`encryption` in the report gives the hint). A wrong password is refused (`422 WRONG_PASSWORD`) with nothing changed and no safety backup made.
  - Personal data and secrets are restored only by a Replace restore **into the environment they came from**; into another environment they are always skipped. A restore sends no email, fires no webhook and charges nothing. The safety backup made first is encrypted with the same password.
  - Provider keys stay sealed with the installation's key inside the encrypted section; keys this installation cannot open are not written and are listed under `to_finish`.
  - The backup list shows `encrypted` and `hint`.
- Spec 064, step 2 (complete backups and careful restore):
  - **Backups are complete.** Beside content they hold the full version history, schedules, settings (languages, forms, retention) and integrations (webhooks and payment providers, never a secret), each section with its own checksum. `POST /v2/admin/export/` takes `complete: true` for the same. Nightly backups are complete too.
  - **A Replace restore backs the environment up first** ("Before restore of …", kept seven days, shown in the list as a safety backup), also for `POST /v2/admin/import/` with `mode: "replace"`; `safety_backup: false` skips it. The report names it.
  - **The Admin UI asks for the environment's name** before a Replace restore or import, and the tenant's name too for Production.
  - **Where a package comes from decides what is restored** (`relation` in the report). Same environment: history, schedules, settings and webhooks return to the backup; collection items keep their numbers. Another environment: webhooks arrive switched off, the target's own webhooks and payment providers are kept, version history is not copied, and the site address stays the target's. `sections` and `to_finish` in the report say what happened and what is left to do by hand.
  - A restore never shortens a retention period, changes audit log retention, or invents a secret.
  - The backup list shows what each backup holds and when it was last verified (`kind`, `expires_at`, `holds`, `last_verified_at`, `last_verified_ok`).
  - Fixed: importing or restoring an item that had a published version and newer unpublished changes in the same language failed with a database error (both versions were numbered 1), which failed the whole restore.
- Spec 064, step 1 (checksums and Verify):
  - Packages are written as **version 2**: a manifest with a SHA-256 checksum per section and per media file, and one over the manifest. Version 1 packages (sample packs, tools, hand-edited files) are read as before.
  - **Verify** checks a package without changing anything: `POST /v2/admin/verify/`, `GET /v2/admin/backups/:id/verify/`, `GET /v2/admin/backups/nightly/:date/verify/`; in the Admin UI a Verify button on each backup and nightly backup, and automatically on a file chosen for import.
  - Import and restore verify first. A damaged package is refused (`422 PACKAGE_DAMAGED`, nothing changed, also on a dry run) and names what is damaged. `allow_damaged: true` imports the rest, skipping each damaged section whole; the Admin UI asks first, and the audit log records it.
- Admin: after a switch, pages get the new tenant and environment in their first render (the tenant context lagged one render behind the layout), and the Nightly backups card ignores an out-of-date answer. The card could show the previous environment's backups, with Restore acting on them.
- Admin: pages that read the active tenant and environment from the tenant context follow a switch. The context copied them once, so after switching environment the Backups page still named the previous one ("Import into Production" while in Development), and its Nightly backups card listed, and would have restored, the previous environment's backups. Commerce, banners and other screens that key reloads on the environment id were affected the same way.
- Editing published content (pages, posts, collection items):
  - The editors say "Unpublished changes" for as long as a draft is waiting, also after a reload, and have a **Publish changes** button. Before, the notice was lost on reload and a published page or post with a draft had no way to publish it.
  - The collection item editor has a status, **Publish**, **Publish changes** and **Unpublish**. Since autosave began writing drafts it had none, so edits to items (products, menu items, FAQs) could not go live from the Admin UI. It and the collection list now read drafts too.
  - API: reads with `preview=1` report `has_unpublished_changes` on a page and a post, and `meta.status` and `meta.has_unpublished_changes` on collection items. A save that changes nothing no longer records a version (autosave and repeated Save used to add "No changes" versions).
- Security: no high or critical advisories are left in production dependencies (`pnpm audit --prod`: 83 high before). Overrides raise about twenty transitive packages to patched releases (`minimatch`, `brace-expansion`, `fast-uri`, `postcss`, `hono`, `ws`, `lodash`, `markdown-it`, `tar` 8 and others). Direct upgrades: `zod` 4 in the API and the Admin UI (`z.record()` now names its key type), `bcrypt` 6 (no `node-pre-gyp`), `@bull-board` 9, Tiptap 3.35. The Admin UI's unused `resend` package is removed (email goes through Resend's HTTP API). Prisma stays at 7.3 in the Admin UI: the newer CLI brings in `elkjs` (EPL-2.0).
- Starters: shop tiles in the bordered and elevated card styles have inner spacing for their text, the image runs to the card's edges, and a note on a tile sits at the bottom; the text used to touch the border.
- Admin: switching tenant keeps the kind of environment you are in (Production stays Production), falling back to the tenant's default. It used to pick the default or the first environment created, which for most tenants is Development, so settings meant for Production were saved there.
- CI: the workflow runs only when started by hand (`workflow_dispatch`); it no longer runs on pushes or pull requests.
- Security (review findings, low):
  - Feeds: the post HTML in Atom `<content>` goes through an allowlist (`sanitize-html`), like the sites' own rendering; author email addresses are no longer published (Atom has the name only, RSS uses `dc:creator` instead of `<author>`).
  - Media: every upload that is not an image, video or audio file (PDF, Word, zip, unknown types) is stored as a download with `nosniff`. `MEDIA_INLINE_PDF=true` keeps PDFs viewable in the browser. Files already in storage keep their headers.
  - Audit actor: in production the API believes a person named in `X-Loomwork-Actor` only with `X-Loomwork-Actor-Signature`, an HMAC made with `PROVISIONING_SECRET`; the Admin UI signs every request it proxies. A write key that only names someone is recorded as the key. Deploy the Admin UI before, or together with, the API: an older Admin UI's changes are recorded under the key until it is updated.
- SvelteKit and Nuxt starters: behind a proxy the visitor's address comes from `X-Forwarded-For` again. These two prefer the framework's connection address, which on a platform like Railway is the gateway's private address, so every visitor of a site shared one per-visitor limit (5 form submissions per 10 minutes for the whole site). A private or loopback connection address now gives way to the forwarded header.
- Starters and website: optional `LOOMWORK_API_INTERNAL_URL`, the API's private address for server-to-server calls at run time. Builds, Content-Security-Policy and image hosts keep using `LOOMWORK_API_URL`. With the sites on a private network, the API's `VISITOR_IP_TRUSTED_PROXIES=private` lets only them name a visitor's address.
- API: `TRUST_PROXY` as a hop count works again. Fastify 5 ignores a numeric `trustProxy`, so after the upgrade the API saw the platform gateway's address for every caller (rate limits and audit addresses). A count is now honoured when the nearest peer is a private address; forged entries to the left of the trusted hops are still ignored, and a peer that connects directly from a public address is not trusted.
- Security (review findings, medium):
  - Visitor address: the API never reads a caller-supplied `X-Forwarded-For` for forms and commerce; without `X-Loomwork-Visitor-IP` the caller is the visitor (`request.ip`). New `VISITOR_IP_TRUSTED_PROXIES` (addresses, CIDRs or `private`) limits who may send that header; unset, any caller with a key may, as before. Site servers on a starter from before the header existed must update, or all their visitors share one limit.
  - Rate limits live in Redis in production (`RATE_LIMIT_STORE`), so replicas share one count and a restart does not reset it: the global limiter and the per-visitor and per-key limits on forms and commerce. A Redis outage falls back to memory. `TRUST_PROXY=true` is refused in production. The MCP server's in-process calls count against the caller's address.
  - Webhooks (content webhooks and the form pipeline's webhook step) must be https in production; new `WEBHOOK_ALLOWED_HOSTS` is the complete list of hosts they may call when set. Delivery history records what the receiver answered ("Client error: 404") or "No response": no longer whether a connection was refused, timed out or failed to resolve.
- Security: the API runs on Fastify 5.12 (from 4.29) with its plugins (`@fastify/cors` 11, `helmet` 13, `jwt` 10, `multipart` 10, `rate-limit` 11, `sensible` 6, `swagger` 9), clearing Fastify's high advisories. Kept the same on purpose: a JSON content type with no body is still accepted (the Admin UI sends it on DELETEs; Fastify 5 refuses it by default), and lookups by route pattern (demo-visitor masking, audit actions, metrics labels) still see `/v2/pages/` for a prefix root route through the new `routePattern()` helper. Changed: `Strict-Transport-Security` is one year (was 180 days); a `;` in a path is no longer a query separator.
- Admin: the Content-Security-Policy allows images from any https host (media storage or a CDN, tenant logos, profile pictures, sample previews), as the sites' policy does; scripts and connections stay limited to known hosts. Sample previews from www.loomwork.link were blocked.
- Security: Astro 7.5.2 and `@astrojs/node` 11.2.1 in the Astro starter and the website (remote code execution through AVIF image optimization in Astro before 7.2.8); the website adds `@astrojs/markdown-remark` for its rehype plugin, which Astro 7 no longer installs by default.
- Admin: the Docker build takes `S3_PUBLIC_URL` / `AZURE_STORAGE_PUBLIC_URL` as build arguments, so the Content-Security-Policy allows the media host; with media on its own host every image in the Admin UI was blocked. Set the variable on the Admin service too.
- Security: overrides raise `proxy-addr` to 2.0.8 (IP spoofing through IPv4-mapped IPv6 trust), `cross-spawn` to 7.1.x and `tar` to 7.5.24.
- Docker: `admin/tests` and `admin/e2e` are left out of the build context; Next.js 16.5 type-checks them during `next build`, and one test imports from `api/`, which the Admin image does not contain.
- Security: Admin UI on Next.js 16.5.3 (from 16.1.6) and better-auth 1.7.30 (from 1.4.18), clearing their critical and high advisories; sign-up, sign-in, session, password change and reset, sign-out and the auth audit events were exercised against a real database.
- Repository: `internal/` holds private notes (the security status) and is left out of the public repository.
- Media uploads: M4A audio is recognised (it was taken for video), and zip files are accepted and always served as a download with `nosniff`; the database tests use real file bytes now that uploads are checked against their content.
- Admin: the cross-origin guard on `/api/*` also accepts the configured public address (`NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`, `ADMIN_PUBLIC_URL`). Behind a TLS-terminating proxy the server sees its internal address, so every save was refused with "Cross-origin request refused".
- SvelteKit starter: `sanitize-html` is a devDependency, so adapter-node bundles it into the server; the Docker image (which carries no `node_modules`) crashed at start with it under `dependencies`.
- Railway runbook: two proxy hops, `TRUST_PROXY=2` on the API and `LOOMWORK_TRUSTED_PROXY_HOPS=2` on the sites (measured; with 1 the audit log recorded a Railway proxy address for every caller).
- Admin: the form entry view puts `'use client'` before its imports again (the production build refused the file).
- Publish scan: the env-file rule matches dotenv files only (`.env`, `.env.*`, `*.env`), not source files named `env.ts`; the scanner's own tests build their fake keys from parts.
- Security: `fast-jwt` 6.3.8 (algorithm confusion, cache confusion, empty HMAC secret and unsigned-token advisories) and `fast-xml-parser` 5.12.1 (entity encoding bypass and entity expansion DoS, through the AWS SDK used for S3/R2 media), raised through the root `pnpm.overrides`.

- **PostHog cookieless mode:** every starter (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core) and loomwork.link start posthog-js with `cookieless_mode: 'always'`. Nothing is stored in the browser, and PostHog counts unique visitors and sessions on its servers from a daily-salted hash of IP address and user agent, instead of counting every page load as a new visitor. The PostHog project needs Settings → Web analytics → Cookieless tracking turned on.
- Session recording and autocapture are now off in the Nuxt, SvelteKit and ASP.NET Core starters too, matching Next.js and Astro.
- Generated privacy pages explain the one-way hash, the daily salt and that no profile is created.
- **Marketing videos** in `marketing/videos/` (editing a page, blogging, forms and pipeline, shopping, site settings, media, trust and operations, overview reel), each in 16:9, 1:1 and 9:16 with a poster and `.srt` captions, and `pnpm marketing:videos` to re-record them from the local showcase.
- `scripts/publish-public.sh` leaves out the paths in `scripts/public-exclude.txt` (the video files for now).

- **Admin UI email through Resend** (`RESEND_API_KEY`, `EMAIL_FROM`; HTTP API, no new dependency): password reset, email verification (on sign-up and from the profile page), team invitations and resends, with branded HTML and text templates. Without a key, development logs the message and production logs only a warning. Failed sends are logged without secrets and audited as `email.send_failed`; the forgot-password answer is the same whether or not the account exists or the send fails.
- Team page: invite responses report `emailDelivery`, and the page offers the invite link to copy when the email wasn't sent.
- **Changed:** `EMAIL_PROVIDER` is no longer used; `requireEmailVerification` stays off so existing unverified accounts can still sign in.
- **Fixed:** Admin password reset. The forgot-password page called `/forget-password`, which BetterAuth 1.4 doesn't have (404); it now calls `/request-password-reset`, and the link is emailed instead of printed to the server log.
- **Security:** reset links, verification links and invite tokens are no longer written to logs in production.

- **Fixed:** Admin post editor: Create Post sends `author`, `categories` and `tags` (no more 400); drafts and scheduled posts open (`GET /v2/posts/{slug}/` honours `preview=1` with a write key); posts can be deleted and tagged; a deleted post's or page's slug can be reused (a live duplicate returns 409, never 500).
- **Fixed:** Admin landing-page sections show their fields (saved as `{ type, fields }`); gallery fields show thumbnails with add, replace and remove; Export is hidden from the demo visitor and roles the server refuses.
- **Fixed:** switching environment in the Admin header reloads the page content and the role for that environment.
- **Fixed:** the webhook dialog offers every event the API supports (forms, orders, media), grouped by area.
- **Fixed:** `create-loomwork-site` drops repo-only steps from chained scripts, so scaffolded Nuxt and SvelteKit sites build.
- **CI:** the database tests build the sample packages first.

- **Website videos:** the product videos on www.loomwork.link as CMS media: the overview reel on the home page, each feature's video on /features/, and a new /tour/ page; a `videos` collection and `video` section type in the loomwork-site sample; a native, lazy video player with transcripts; VideoObject JSON-LD and video sitemap entries; `pnpm marketing:web-cuts` (720p web cuts).
- **`pnpm showcase:provision --merge [--only <set>]`:** imports a sample over existing Production content without deleting anything.
- **Fixed:** merge and skip-existing imports matched collection items from another environment by number and added copies; they now match by `slug`.
- **Developer guide:** new pages for Forms, Products, Orders, Themes, Analytics, Audit log, Team and roles, and CLI tools; Commerce split into Products, Checkout and payments (same URL) and Orders; the sidebar is grouped by feature area.
- **Fixed:** Admin repeater rows are labelled by their content ("Size: 250 g", a variant's title or SKU) instead of "Item 1", and the add button names the item.
- **Security:** the Admin's pending-invites list no longer includes invite tokens (any member could list them, and a token is enough to join).

- **Security:** the Admin content proxy enforces the team-roles table: Editors can no longer change content types, collection schemas, locales, organization or SEO settings, the theme, delete authors or forms, or change commerce credentials; unknown `admin/*` areas are Admin-only. Editors can still save banners and social links.
- **Security:** Admin API key routes are for Owners, Admins and super admins only, by role in that environment, and only for an environment of the tenant in the URL (an Admin of one tenant could manage another tenant's keys). Environment details leave keys out below Admin.
- **Fixed:** form review and mention emails link to the response in the Admin (`/open/<environment>/content/forms/<form>/entries/<response>`); sign-in returns to `callbackUrl` when it is a path on this site.
- **Added:** the orders search also matches an exact SKU on any order line.

- **Fixed:** with two Admin tabs open, a change made in a tab showing one tenant could be saved to the tenant another tab had switched to. Requests to `/api/cms`, `/api/commerce` and `/api/forms` now name the environment the page shows (`X-Loomwork-Environment`); the proxies refuse a mismatch, and any write naming none, with `409 ENVIRONMENT_CHANGED` before anything reaches the API, and record `admin.environment_mismatch` (denied). A dialog explains it and offers Reload (never automatic).
- **Added:** Settings → Commerce says a disabled provider isn't offered at checkout, and a successful connection test of a disabled provider offers "Enable <provider> now".

#### Spec 061 - Notification banners

- **The `site.banners` site setting:** up to 10 ordered banners. Each has:
  - a message in limited Markdown, a title, a call to action and a tone;
  - a UTC start and end window, and a display time zone;
  - site or page scope: exact paths or `/prefix/*`, with exclusions;
  - dismissible and collapsible switches, locales and translations.

  The API validates them and sets `updated_at` on save, keeping it when a banner is unchanged.
- **`GET /v2/seo/site/`** returns only the banners active now, plus `banners_next_change_at`. With `preview=1` (write
  key) it returns all banners. Changes are audited as `seo.site.updated`, with field names only.
- **`@loomwork-cms/client`:** `SiteBanner`, `BannerLink`, `BannerText` and `BannerTone` types, and `seo.site({ preview })`.
- **Admin UI, Settings → Banners:**
  - status chips, and reorder by drag or buttons;
  - an editor with time-zone pickers showing UTC, path suggestions and a warning when a path matches no page;
  - a live themed preview in light and dark, at phone and desktop widths;
  - editors and above can save; viewers and the demo visitor get a read-only view.
- **Starters and the website:** banners sit under the demo bar and above the header.
  - The shared core is `activeBanners()`/`bannersHtml()`; ASP.NET Core has a C# port.
  - `/lw-banners.js` applies the dismissed and collapsed states before paint, keyed by id and `updated_at` in
    localStorage (no cookies). It is CSP-safe, and banners still show without JavaScript.
  - The theme gains AA-checked `--lw-banner-*` tone tokens.
  - Content caches expire at `banners_next_change_at`.
- **Samples:** banners on Ember & Oak (site-wide, dismissible), Harbor Table (`/reservations`, collapsible) and Relay
  (a maintenance warning). The pack validator checks banners.
- **Docs and checks:** a developer guide page, "Notification banners", an e2e `banners` project and banner checks in
  the responsive audit.

#### Spec 062 - Social links and sharing

- **`site.social`:** up to 12 profiles across 20 networks. When `organization.same_as` is empty it is derived from
  them, except email and RSS.
- **`site.sharing`:** the share networks in order, the page kinds that get a share bar, and a `via` handle.
- **Complete link previews per page kind:**
  - every kind has `og:url` (the canonical URL), `og:image:alt` and `twitter:image:alt`;
  - posts get `article:section` and `article:tag`;
  - collection items take their image from hero, featured or gallery fields, with alt text from `<field>_alt`;
  - products get `og:type=product` with `product:price:*` from the default variant;
  - events carry their date in the shared title and description.
- **Admin UI, Settings → Social:** an ordered profile list, the share options and a live preview. Changes are
  audited; viewers and the demo visitor get a read-only view.
- **Every starter and www:**
  - footer social links: icon and label, `rel="me noopener"`, 44 px targets, themed. The monochrome icons come
    from Simple Icons (CC0) or are drawn in-house;
  - a reusable `social_links` section;
  - a share bar after posts, and after pages, collection items and products when enabled. Links are built on the
    server, with no third-party scripts. Copy link and the device share sheet appear where supported, the bar
    always shares the canonical URL, and a `share` analytics event goes through the existing consent. The ASP.NET
    Core CSP is unchanged.
- **Samples:** fictional profiles on reserved `<network>.example` hosts, and share bars on every demo's posts,
  Wayfarer's destinations and Volta's and Ember & Oak's products. www's profiles stay empty until the real links
  exist.
- **Also:** a "Social links and sharing" guide page, an e2e `social` project, and a share-bar overflow check in the
  responsive audit.
- **Fixed:** Next.js post heads lost their `article:*` tags; product pages in Next.js, Astro and ASP.NET Core used
  the generic site SEO.

#### Spec 063 - Media metadata and discovery

- **Embedded IPTC/XMP metadata** in every sample-set and www image, with title, description (the alt text),
  creator, credit line, copyright, usage terms and licensor. Loomwork is credited only for media it made; photos
  carry their real photographer, source and licence, and GPS and camera data are stripped. Videos and PDFs get
  title, comment, artist and copyright. `pnpm media:metadata [<set>|www] [--check]` re-stamps idempotently, and the
  sample tests fail on missing metadata or leftover GPS data.
- **Media credit and licence fields:** migration `20261223000000_media_credits` adds them. They are set on import,
  included in export and backup, and editable through `PATCH /v2/media/{id}/` (audited) and in the Admin media
  library.
- **Structured data:** `resolveSeo` emits an `ImageObject` (with creditText, creator, license and
  acquireLicensePage) for pages, posts, items and products, and a `VideoObject` for each video. The starters'
  product and event JSON-LD use the same image object.
- **Sitemaps:** the API's page sitemaps and www's sitemap list images and videos.
### Showcase review build

- **Added:** the header's Menu button works without JavaScript (switched off, blocked or not loaded yet) in every
  starter and the website. "Menu" and "Close menu" links stand in for it with CSS `:target`, and the script hands
  over to the real button with no layout shift.
- **Fixed:** re-measuring the header while the menu was open closed it. A Next.js development hydration mismatch on
  notification banners is gone.
- **Fixed, deployment:**
  - the release image includes and builds the workspace packages, so the worker no longer fails with
    `ERR_MODULE_NOT_FOUND` for `@loomwork-cms/forms`;
  - the Dockerfiles have no build-cache mounts, which Railway's builder rejects.
- **Added:** `scripts/publish-public.sh` publishes HEAD to the public repository as one clean commit.

- **Changed:** demo sites end with a Loomwork panel after the footer, in Loomwork's own look on every theme. It has:
  - "This is a Loomwork demo", with a line saying the business is fictitious;
  - "Explore Loomwork →";
  - a "More demos" card for each other demo, with what it is, its starter and a colour swatch;
  - the project links.

  It replaces the plain "More demos" footer links. On demos, the site's footer keeps only its own Contact, Privacy
  and Cookie settings links.
- **Added, website:** a "Built with Loomwork" page (`/built-with-loomwork/`, a CMS page in the loomwork-site
  sample) on how loomwork.link runs on Loomwork: what it's made of, the features it uses, how a change reaches the
  page, and links to its source and content package. www's footer "Built with Loomwork" leads there.

- **Added:** gallery images open in the lightbox in every starter and the website, even without alt text. Each
  gallery is its own group, and its caption is never empty: the image's alt text, else "The Dolomites — photo 2 of 5" (the page title).
  Server-rendered links open the full image without JavaScript. Tiny images, logo grids and `data-no-lightbox`
  stay out.
- **Added:** `<field>_alt` lists (`gallery_alt`, `images_alt`) give each gallery image its own alt text and
  caption, and are never shown as facts. Every gallery in every sample set has one (65 galleries, 245
  descriptions). The schemas declare them, and a pack test checks them.
- **Changed, facts:**
  - choice values read as labels;
  - editorial flags are hidden;
  - an item's latitude and longitude become one "Location" linking to OpenStreetMap;
  - unit-suffixed numbers read naturally ("8 days").
- **Changed, ASP.NET Core:** repeater rows show their text without a heading and their facts on one line, and a
  section's only repeater is unlabelled.
- **Changed, form errors:** errors sit under their field with a marker; the field gets a bar and checkboxes an
  outline. The consent message says "Tick the box to continue".
- **Changed, samples:** Halcyon Hart's prices are up 33%; gift vouchers keep their face values.
- **Fixed:**
  - Nuxt and SvelteKit gallery photos no longer reuse the item's `image_alt`;
  - ASP.NET gallery alt is the image's own (no "Name (2/3)"), and quote and icon images read their `_alt`;
  - Astro and Next.js render logo lists as a logo grid.

- **Security:** site forms (Next.js, Astro, Nuxt and SvelteKit starters, and the website) no longer put what a
  visitor typed into the URL when the form is submitted before its script loads or without JavaScript. Every form
  posts to the site's own form route. The route refuses cross-site posts (a proxy-aware Sec-Fetch-Site/Origin check)
  and keeps the result in a signed, HttpOnly, 10-minute cookie scoped to the page; pages showing a result are
  never cached.
- **Fixed:** forms work without JavaScript. The server validates with the shared form engine and submits exactly as
  the script does, then redirects (post/redirect/get) to the errors and kept values, the next step, or the ending.
  A form with the Turnstile spam check says the check needs JavaScript and keeps the answers. In SvelteKit, the
  starter's own form-post check replaces the framework's, which refused same-site posts over http when `ORIGIN` was
  unset.
- **Security (Admin UI):**
  - sign-in over HTTPS no longer loops back to `/login` (the middleware now recognises the `__Secure-` session
    cookie);
  - forms with passwords or credentials always POST.
- **Fixed:** the Next.js Docker image has a writable `.next/cache`.

- **Added:** blog posts in every starter and on the website end with "Previous post" / "Next post" links
  (`nav.post-nav`, `rel="prev"`/`rel="next"`). They show the older and newer published post in the same locale and
  preview mode, with title, date and thumbnail, as two themed cards that stack on phones. The shared logic is
  `post-nav.ts`; ASP.NET Core has `Rendering/PostNav.cs`. They need one cached posts-list request.
- **Changed:** post bodies are a lightbox scope in every starter and the website, so content images enlarge,
  grouped per article. The website's post featured images always enlarge.
- **Added:** `pnpm showcase:lighthouse [--local] [--only=…]` runs Lighthouse for every showcase site, mobile and
  desktop, and prints a summary of the failing audits. Reports go to `.showcase/lighthouse/`. Only scores from the
  deployed sites are published.
- **Added:** `pnpm showcase:local --reimport` reloads every tenant's sample content. `--public=<template>` gives a
  remote preview through tunnels: media, the Admin origin, CORS, site URLs and the links between sites use the
  public URLs, and `.showcase/ngrok.yml` is written.
- **Changed:** the website's live demo links open in a new tab, announced to screen readers.
  `LOOMWORK_LINK_ORIGINS` (website) and `LOOMWORK_DEMO_LINKS` (starters) point them at the local or preview URLs.
- **Changed:** Ember & Oak has an editor-chosen menu of seven short links; About and FAQ move to the footer.
- **Fixed, from Lighthouse:**
  - www's hero image loads eagerly at high priority, and known images reserve their space;
  - code comments in the dark theme meet AA contrast;
  - ASP.NET repeater labels no longer skip a heading level;
  - Next.js and Astro sites have a site icon, so there is no `/favicon.ico` 404.
- **Fixed, from the end-to-end run:**
  - the SAMPLE SITE pill printed;
  - Volta's sequence slider lost keyboard input to the scroll that focusing it starts.
### Responsive design

- **Added:** `pnpm test:responsive`, an audit of every demo site and the website on 2024–2026 phones and tablets
  (portrait and landscape) and three desktop widths. It checks for horizontal overflow, overlapping text, touch
  targets, text size, iOS input zoom, broken images, fixed elements, demo-bar height, and the header menu's keyboard
  and screen-reader behaviour. Reports and screenshots go to `e2e/responsive/output/`.
- **Added:** a responsive header in every starter and the website: one row when the links fit, otherwise an
  accessible Menu button (Esc, focus return, scroll lock, 44 px targets). The shared core is `nav.ts`; ASP.NET uses
  `nav.js` and `NavLayout`.
- **Changed:** fluid layout foundations: grid children that can shrink, wrapping emails and URLs, CMS forms that
  size to their column, media capped at the column width, tables and code that scroll in their own box, 16 px form
  fields, 44 px link targets and whole-card links.
- **Changed:** the demo bar is at most two lines on phones (short text, with the full sentence kept for screen
  readers). The SAMPLE SITE pill has a 44 px target and respects safe areas, and the cookie banner and DJ player
  never cover it.
- **Fixed:** Ember & Oak's header wrapped and its cart was cut off at desktop widths, and its contact details
  overflowed. The main navigation could not be reached on phones in the Nuxt, SvelteKit and ASP.NET starters.
### Added

#### Lightbox

- **Image lightbox** in the Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core starters, and on the website.
  - **What opens:** content images (rich text, image and gallery fields and sections, steps, detail and post images, maps, product galleries, unlinked cards), and on the website the diagrams, feature art, how-it-works steps and demo screenshots.
  - **The dialog:** a native `<dialog>` with captions and "n of N"; ←/→ and swipe to browse; zoom to 2× with drag and arrow-key pan; Esc or backdrop to close, with focus returned; a live region. No dependencies.
- **Server markup** wraps eligible images in `<a href="<full image>" data-lightbox>`, so the image still opens without JavaScript.
  - Opt in with `data-lightbox` or `data-lightbox-scope`, opt out with `data-no-lightbox`, and group with `data-lightbox-group`.
  - The shared core is `lightbox.ts`; ASP.NET Core has `wwwroot/js/lightbox.js`. The Content-Security-Policy is unchanged.
- **Product pages** browse all of a product's images, and the link follows the selected variant.

#### Spec 060 - Site themes

- **The `theme` site setting:** mode, light and dark palettes (#RRGGBB), heading and body fonts from 16 open-source families (`THEME_FONTS`), corner radius, and header, hero, cards, buttons and density variants. The API validates it, and the TypeScript client has its types.
- **Distinct themes for the seven demos** (warm and earthy, editorial, fine dining, bright product, bold minimal, nightlife, product launch), checked against WCAG AA contrast in both schemes by the sample tests.
- **Admin UI, Settings → Theme:**
  - presets from the seven demo themes; light and dark palettes with live contrast checks and a one-click fix;
  - fonts shown in their own families, and layout variants as choice cards;
  - a live preview in both schemes;
  - saves through the site settings endpoint (audited), keeping other settings. Read-only for editors, viewers and the demo visitor.
- **Fixed:** the SEO settings page shows API validation errors by field, instead of "[object Object]".
- **Every starter and the website render the theme** (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core):
  - a pure `theme.ts` (C# port `Theming/SiteTheme.cs`, byte-for-byte equivalent) turns `site.theme` into `--lw-*`
    CSS custom properties for light and dark, with derived hover, soft, link, focus, danger and surface tokens;
  - `data-theme-header|hero|cards|buttons|radius|density` attributes on `<html>`, and the default colour scheme;
  - variant stylesheets for every option, built on the responsive header. The shop, forms, motion sections, player
    and footers follow the theme; the demo bar and SAMPLE SITE pill keep Loomwork's yellow;
  - no theme set means no change: no attributes, no styles and no font downloads.
- **Contrast guard:** text, muted, surface and button pairs below 4.5:1 are nudged to AA (the same algorithm as the
  Admin UI's theme editor), with a warning in development.
- **Self-hosted fonts:** the 16 `THEME_FONTS` families from `@fontsource` (SIL OFL, unmodified; latin
  400/600/700), copied in at build time by `scripts/fonts.mjs` (vendored into `wwwroot/fonts` for ASP.NET Core).
  Only the two families in use load, with `font-display: swap` and preloads.
- **`theme-color`, `color-scheme` and `/manifest.webmanifest`** come from the theme on every site.
- **ASP.NET Core** serves the theme tokens from `/theme.css` (ETag, content-hashed URL), so its strict CSP is unchanged.
- **The website** uses the Loomwork brand theme (`samples/loomwork-site`); its light/dark toggle defaults to the
  theme's mode.
- **Admin UI:** the theme editor's starter default uses pill buttons, matching the unthemed starters.
- **Fixed:** the website stylesheet had a `pre` rule left open, which swallowed the lightbox, grid and touch-target
  rules after it. The Next.js Docker image now includes `public/`.

#### Spec 059 - Showcase demos

- **`samples/halcyon-hart`,** "Halcyon Hart", a fictional event DJ:
  - content: a video hero, mixes, theme nights, packages with add-ons, an events calendar with booked dates, video case studies, testimonials, a press kit (PDF and ZIP), a gallery, social links and a small catalog;
  - forms: `booking` (a date check that jumps to "already booked", an estimate, and branching that sends weddings to review and corporate events to an assignment), `contact` and `newsletter`.
- **All Halcyon Hart media is generated by code (CC0):**
  - a seamless 16 s club-scene hero loop (WebM VP9 and MP4 H.264, 1080p and 720p, under 4 MB each), plus case-study clips and stills;
  - six mix previews from a small JavaScript synthesiser, with waveforms;
  - a press kit PDF and ZIP from the project's own writers;
  - `pnpm samples:av`. Sample tooling handles video, audio, PDF and ZIP with per-kind budgets.
- **Twelve showcase section types in the Nuxt/SvelteKit shared core:**
  - the sections: video hero, in-page navigation, mixes playlist, Spotify and Mixcloud embeds, theme nights, packages and pricing, events calendar (Event JSON-LD, .ics), video case studies with lightbox, testimonials, press-kit download, CMS form section and social links;
  - a persistent audio player that keeps playing across navigation (Media Session API, keyboard controls);
  - an `embeds` consent category with click-to-load placeholders, and per-category cookie settings.
- **Editor-chosen menus:** site settings accept `navigation.main` and `navigation.footer`. The Next.js/Astro core uses them when set and falls back to automatic menus otherwise. Volta's header is trimmed to six links.
- **Fixed:** the Volta exploded-view labels for the wheels, motor and drivetrain now sit clear of their parts.

#### Spec 058 - Showcase operations

- **Showcase manifest** (`scripts/showcase/showcase.json`): eight tenants, www plus seven demos.
- **`pnpm showcase:provision`** (idempotent):
  - tenants, branding and sample imports (dry run, then replace);
  - each site's base URL and form notifications, and 7-day retention on the demo tenants;
  - a read key and revalidation webhook per site, and the read-only visitor;
  - variables go to the gitignored `.showcase/railway-vars.env`.
  - Also `pnpm showcase:reset [set]`.
- **`pnpm showcase:local`:** the whole showcase on local ports, in its own compose project, for review before any deployment. `pnpm showcase:check [--local]` runs smoke checks for each host.
- **Read-only demo visitor** (`User.isDemoVisitor`):
  - personal data masked on the server (the `X-Loomwork-Mask-Personal-Data` header, honoured only with a write key or the provisioning secret);
  - a demo banner in the Admin UI;
  - no exports, keys, webhooks, backups, settings or account changes, and sign-ins rate-limited by IP.
- **Retention:** per-environment `settings.retention`, with a daily `retention-prune` job and a `retention.pruned` audit event.
- **Sample content gallery** in Settings, Sample content: sha256 check, dry run, and merge or replace import. Also `pnpm samples:index` and a release workflow that attaches the sample packages.
- **Nightly backups:** packages of every environment to a private S3-compatible bucket (`BACKUP_S3_*`, `BACKUP_RETENTION_DAYS`), listed and restorable (dry run first) in Admin Backups.
- **Runbook** (`deploy/railway/loomwork-link.md`), starting with "Step 0: review locally".
- **Changed:**
  - The worker starts every job from a registry, so scheduling and version cleanup now actually run.
  - Commerce quotes aren't written to the audit log.
  - The content proxy checks roles.
  - The import limit is configurable (`IMPORT_MAX_BYTES`).
  - Deploy templates generate `COMMERCE_SECRET_KEY`.
- **Fixed:** deleting or downloading an environment backup requires Owner or Admin.

- **`samples/volta`,** "Volta One", a fictional electric bike launch:
  - pages, features, specs, colourways, story moments, FAQs and a journal;
  - a pre-order deposit in 4 colours × 3 frame sizes, plus accessories;
  - forms: `book-test-ride` (routed to a studio per city), `contact` and `newsletter`.
- **Code-rendered media for Volta,** all drawn from one 3D model of an original bike (`pnpm samples:graphics volta`):
  - parallax hero layers, exploded-view part layers with alignment data, a 36-frame 360° spin, colourway renders, close-ups and story renders;
  - CC0 and public-domain city and landscape photos.
- **Motion sections in the Next.js and Astro shared core:**
  - the sections: `parallax_hero`, `pinned_sequence`, `exploded_view`, `image_sequence` (scroll scrubber), `counters`, `story_band` (horizontal scroll), `colour_switcher` (bound to commerce variants with `?sku=` deep links) and `feature_spotlight`;
  - they use CSS scroll-driven animations with a fallback, stay static under `prefers-reduced-motion`, and are readable without JavaScript;
  - cross-document view transitions;
  - axe finds 0 violations on the demo's pages.
- **Demo marking (spec 052 revision),** in every starter:
  - a compact signal-yellow demo bar and a fixed "SAMPLE SITE" badge, both in labelled landmarks;
  - footer links to loomwork.link, the demo gallery, the source and the project page;
  - a "More demos" list (`LOOMWORK_DEMO_LINKS`).
- **Launch demo screenshots and a scroll-through video** in `website/public/images/screenshots/demos/launch/`.
- **`create-loomwork-site`** offers the `volta` and `loomwork-site` samples.
- **Fixed:** choice fieldsets only carry `aria-required` as radio groups, and form links stay reachable on demo sites.

#### Spec 052/055 - Website

- **Website on Loomwork:** www.loomwork.link renders its marketing pages, quick starts and blog on request from the Loomwork tenant through `@loomwork-cms/client`.
  - Content is cached in memory for 5 minutes and cleared by a signed `/api/revalidate` webhook.
  - When the CMS is down, the last good copy is served; a freshly started server answers with a 503 page.
  - The developer guide stays Markdown in the repo. The site runs on Astro's Node adapter, with a Dockerfile and `railway.json`.
- **`samples/loomwork-site`:** the website's content as a sample set (four page types, four collections, 15 pages, 3 posts, and `contact` and `newsletter` forms), loadable like the demos. Sample tooling supports fenced code blocks and a `"fictional": false` flag for real sites.
- **Conversion pages:**
  - `/demos/` (seven demos), `/start/<framework>/` quick starts (with HowTo JSON-LD), `/roadmap/`, `/changelog/`, and `/samples/` with its `index.json`;
  - "Try the CMS" with the visitor login from the environment, and newsletter sign-up;
  - calls to action tracked as conversion events.
- **Launch features:** `/contact/`, a generated `/privacy/`, cookieless PostHog with consent for cookie-setting providers, footer credits, and share images drawn from CMS titles.
- **Changed:** the canonical host is `https://www.loomwork.link`.

#### Spec 057 - Commerce

- **"Commerce catalog" content template:**
  - collections `products` and `product-categories`;
  - a variants repeater with SKU, options, minor-unit prices (`format: "money"`), currency, stock and Shopify variant ids;
  - installable from Settings, Commerce or `POST /v2/admin/commerce/catalog/install/` (idempotent; merges into an existing shop collection).
- **Public commerce API (read key):**
  - products with flattened variants, availability and price ranges;
  - cart quotes re-priced from the published catalog, with `UNKNOWN_SKU`, `ARCHIVED`, `OUT_OF_STOCK`, `QUANTITY` and `MIXED_CURRENCY` problems;
  - checkout through Stripe Checkout Sessions, PayPal Orders v2 (server capture), the Shopify Storefront `cartCreate` and Amazon Pay Checkout v2 (signed button payload, server completion);
  - order status by token. Rate limits use the forwarded visitor IP.
- **Provider webhooks** at `/v2/commerce/webhooks/:provider/:environmentRef`: signatures are verified (Stripe, PayPal, Amazon Pay's SNS signature, Shopify HMAC), and each provider event id is handled once.
- **Orders:**
  - a state machine (pending → paid, failed or canceled; paid → refunded), with stock decremented when paid and a timeline;
  - an admin list, detail, fulfilment, notes and CSV export (formula-safe);
  - `order.*` webhook events, without personal data.
- **Write-only provider credentials** per environment, sealed with AES-256-GCM (`COMMERCE_SECRET_KEY`), with connection tests and webhook URLs. `COMMERCE_TEST_ONLY=true` refuses live payments.
- **Admin UI:**
  - Settings, Commerce: provider cards with write-only credentials, test or live mode, webhook URLs, connection tests and catalog install;
  - Commerce, Orders: list, filters, detail, fulfilment, notes and CSV export;
  - currency inputs that store minor units.
- **Starters (all five):**
  - `/shop`, `/shop/<slug>` (variant picker, Product and Offer JSON-LD), `/shop/cart` and `/shop/thanks`;
  - a cart in `localStorage`, re-priced through the site's `/api/commerce/quote` on every change;
  - hosted checkout through the site's server routes. PayPal's SDK and Amazon Pay's checkout.js load only after a visitor chooses them;
  - ecommerce analytics events for GA4, Google Tag Manager, PostHog and Plausible.
- **Clients:** `commerce.*` in `@loomwork-cms/client`, `Commerce.*Async` in `Loomwork.Client`.
- **Sample sets:** a shop catalog in all five, and a developer guide page "Commerce".
- **Changed:** collections can have repeater fields, and schemas keep extra field properties.
- **Security:**
  - Demo sites render checkout only in provider test mode, and refuse (`LIVE_MODE_IN_DEMO`) otherwise.
  - Orders, credentials and provider events are never exported, backed up, logged or audited by value.

#### Spec 056 - Audit logging

- **API audit store** (`AuditEvent`): records every write under `/v2/`, export downloads, and every 401, 403 and 429, with actor, action, outcome, resource and request context.
  - Writes are batched and never block a request.
  - A route-to-action map (`api/src/shared/audit/route-map.ts`) comes with a test that fails for any unmapped mutating route.
- **`X-Loomwork-Actor`:** the Admin UI's content and forms proxies send the person's email, and the MCP server sends `mcp`. The header is trusted only with write keys or the provisioning secret.
- **New endpoints:** `GET /v2/admin/audit/` (filters, cursor pagination) and `GET /v2/admin/audit/export.csv`.
- **System events:** scheduled publishing, failed webhook deliveries, form notifications, import and restore counts, and pruning.
- **Admin UI:**
  - every POST, PUT, PATCH and DELETE route records an entry, enforced by a route-scan test;
  - BetterAuth events are recorded: sign-in and failed sign-in, sign-up, sign-out, password change and reset, email verification, OAuth link and unlink;
  - Settings, Audit Log shows one timeline merging Admin and API events, with filters, a detail drawer, and CSV and JSON export (exports are audited).
- **Per-tenant retention:** 30, 60, 90, 180 or 365 days, 2 years, or forever (the default).
  - Owners or super admins only, with typed-name confirmation and a count of what would be pruned.
  - Synced to every environment's API organization.
  - Pruned daily by the API worker's `audit-prune` job and by `pnpm --filter admin audit:prune`, and each run records `audit.pruned`. Pruned entries cannot be recovered.
- **Removed:** the non-working `logAccessDecision`.
- **Security:** audit metadata stores only field names, versions and counts. Passwords, tokens, keys, Authorization headers and query strings are never recorded.

#### Showcase media

- **Sample media:** every post and collection item in the five sample sets now has its own lead image.
  - Ember & Oak: generated product shots for its 12 coffees.
  - Harbor Table: event posters, menu-section cards, and 8 CC0 or public-domain dish photos; events gained a `gallery` field.
  - Relay: 7 new product screens.
  - Northlight: identity boards for every case study.
  - Wayfarer: locator maps for 14 destinations, drawn from Natural Earth (public domain) coastlines.
- `samples/MEDIA-AUDIT.md` and `pnpm samples:audit [--write]` report image coverage per item. The sample-set tests fail on items without a lead image, lead images shared within a collection, and images over 1600 px or 350 KB. `pnpm samples:media` now fits photos inside those limits.
- **Website graphics generated by code** (`pnpm website:graphics`), in light and dark as SVG and WebP:
  - a hero, eight feature illustrations, the architecture and forms-pipeline diagrams, four how-it-works steps and text-only framework badges;
  - an image manifest (`website/src/lib/images.ts`) and `website/public/images/CREDITS.md`.
- `pnpm website:screenshots` (Playwright) captures the Admin UI and the demo sites.

#### Spec 052/053 - Starters: demo mode, CMS forms, analytics

- **Nuxt and SvelteKit** render CMS forms with `@loomwork-cms/forms`:
  - step-by-step and single-page layouts, progress, Back/Next and Enter, conditional fields, jump rules, calculations and hidden query fields;
  - accessible native controls for every field type, errors linked with `aria-describedby`, and focus moving to the first error;
  - the site's own `/api/forms/<key>/submit` and `/events` routes forward with the server-held key and map 422/403/409/429 errors;
  - Turnstile on the last step;
  - pages: `/contact` (the CMS `contact` form, or a built-in fallback), `/forms/<key>`, `/privacy` (generated from what is enabled) and `/demo`.
- **ASP.NET Core** has a C# port of the form engine (tests mirror `packages/forms`):
  - `/contact` and `/forms/{key}` run as a server-side step flow with encrypted state, antiforgery, Turnstile, view and start events, mapped API errors and a built-in fallback;
  - a Content-Security-Policy built from configuration;
  - the site listens on `$PORT`, and the container trusts forwarded headers.
- **Demo mode** (`LOOMWORK_DEMO=true`) in every starter: a banner saying the business and everything offered are fictitious, "Fictitious, for demonstration only" notices on listings, buy/book/sign-up actions pointing to `/demo`, "(Loomwork demo)" page titles, and a fictitious-business description in the organization JSON-LD.
- **Next.js and Astro** use a shared renderer on `@loomwork-cms/forms`:
  - `/contact`, `/forms/<key>`, `/privacy` and `/demo`;
  - the site's own `/api/forms/<key>` and `/events` routes, plus `/api/site-config`, which serves the public analytics and Turnstile settings at run time, so prerendered pages pick up the deployed environment without a rebuild.
- **The Astro starter now always uses the Node adapter:**
  - Content pages stay prerendered, but the static files are now in `dist/client`.
  - The forms, config and privacy pages run on demand.
  - The Docker image listens on `$PORT`, and `--build-arg LOOMWORK_ADAPTER=static` prerenders instead.
- **Removed:** `CONTACT_FORM_ACTION` and the mailto contact forms (replaced by CMS forms).
- **Footer on every page:** Built with Loomwork, Source code (AGPL-3.0), Made by Brent Ferree, Contact and Privacy.
- **Pluggable analytics:** PostHog and Plausible (both cookieless), and GA4 and GTM behind a consent banner with Consent Mode v2 defaulting to denied. One `track()` sends to every enabled provider. Each starter README has an Analytics section.

#### Spec 054 - AI agents and MCP

- `@loomwork-cms/mcp` (MIT): an MCP server for AI coding agents, run with `npx @loomwork-cms/mcp` (stdio) or served by the API at `/mcp` (stateless Streamable HTTP, `MCP_ENABLED=true`, same bearer keys; read keys get read tools only)
  - Read tools: `describe_content_model`, `list_content`, `get_content`, `search_content`, `get_seo`, `list_forms`, `get_form`
  - Write tools, registered only with a write key: `seo_audit`, `create_page_type`, `update_page_type`, `create_collection`, `create_draft`, `update_draft`, `publish`, `upload_media`, `form_submissions`, `form_report`, `export_content`
  - Resources: the developer guide, page-type and collection schemas, and the OpenAPI document; prompts: `implement_page_type`, `model_content`, `migrate_content`, `add_form`
  - Safety: drafts never publish; `publish`, edits to published content and removing page-type fields need `confirm: true`; results are size-capped and paginated; no tool reaches keys, users, tenants or webhooks; every request carries `X-Loomwork-Actor: mcp`
- `AGENTS.md` for the repository, the website, the packages and every starter (each with a `CLAUDE.md` pointer), an "AI-assisted development" section in each starter README, and the developer guide page "Build with AI agents"
- The API Docker image builds the workspace packages it depends on (`@loomwork-cms/client`, `@loomwork-cms/forms`, `@loomwork-cms/mcp`)

#### Spec 055 - Implementor tooling

- `create-loomwork-site` (MIT): scaffold a site from any of the five starters, interactively or with `--framework`, `--sample`, `--dir`, `--yes`, `--force`. It uses published dependency versions instead of workspace links, writes a standalone Dockerfile and a `.env` with fresh secrets (plus the demo stack's keys from `.env.demo`), prints the next steps, and refuses non-empty folders without `--force`. Templates are bundled at build time; inside the repository it copies `starters/` directly
- `@loomwork-cms/cli` (MIT): `loomwork codegen` generates TypeScript declarations or C# records (System.Text.Json) for page types, collections, components and published forms' answers, plus a `ContentTypes` map. Output is deterministic; `--check` is for CI and `--input` for offline models; settings come from the environment or `.env`
- Railway config as code (`railway.json`) for every starter, a "Deploy on Railway" section in each starter README, and `deploy/railway/starters.md` (variables and template steps)
- Dev container (`.devcontainer/`) for GitHub Codespaces: Docker in Docker, Node 22 with pnpm, .NET 11 and 8, `pnpm install` on create, forwarded API, Admin UI and Next.js starter ports; an "Open in Codespaces" badge in the README
- Root scripts: `pnpm create-site`, `pnpm codegen`, `pnpm tooling:test`

#### Spec 053 - Form builder

- **`@loomwork-cms/forms`** (`packages/forms`, MIT): the shared form engine. It covers definitions (21 input types plus statement, heading and section), conditional logic (`all`, `any`, 12 operators, `$score`, `$hidden.*`, `$meta.*`), cascading visibility, step paths and forward jump rules, coercion and cleaning, validation with readable messages, scoring, endings, safe calculation formulas (no `eval`), merge tags, and definition validation. 49 tests

- **Forms API:**
  - forms with draft definitions and published versions; publish, close, duplicate and versions; import and export of one form; nine built-in templates;
  - `GET /v2/forms/:key/` (the published definition without admin-only fields, public settings and a signed started token), view and start counters, file uploads (images and PDFs, 10 MB), and save and continue (30-day resume tokens, partial entries).
- **Submissions:**
  - validated with `@loomwork-cms/forms` against the published version; a 422 lists field errors;
  - Turnstile, honeypot and per-visitor rate limits use the forwarded visitor IP for key-authenticated server-to-server requests;
  - limits and scheduling return 409 `FORM_CLOSED`; spam rules (blocked emails or words, minimum time) mark responses without telling the sender;
  - endings render merge tags.
- **Processing pipeline:**
  - step types: notify, autoreply, webhook (signed, 4 attempts), assign (including round robin), update, branch, review (pause and decide), delay and end;
  - `when` conditions, including `$meta`; every step is recorded on the timeline;
  - runs inline or through the new forms queue and worker, with a sweep for delays and review reminders; dry-run endpoint.
- **Inbox:**
  - filters, search, sorting and pages; single and bulk updates with timeline events and the actor;
  - notes with @mentions, review decisions, reruns and resending notifications;
  - reports (totals, daily series, funnel, field summaries including NPS) and CSV/JSON exports protected against formula injection.
- **Form webhook events:** `form.submission.created`, `.updated`, `.status_changed`, `.disposition_set`, `.assigned`, `.review_requested`, `.approved`, `.rejected` and `.note_added`, plus `form.pipeline.step_failed`, `form.published`, `form.closed` and `form.all`.
  - Answers are sent only with `include_answers` on the subscription.
  - New delivery headers: `X-Loomwork-Event`, `X-Loomwork-Timestamp`, `X-Loomwork-Signature` and `X-Loomwork-Delivery`.
  - The webhooks guide has a "Form events" section with signature checks in Node and C#.
- **Transfer:** forms are included in export, selective export (`form:<key>`), backup and restore. Submissions never are.
- **Sample sets:** a `contact` form in all five, Harbor Table's `catering-inquiry` and Northlight Studio's `project-brief`.
- New env vars: `FORMS_TOKEN_SECRET` (falls back to `JWT_SECRET`), `FORMS_PIPELINE` (`queue` or `inline`), and `ADMIN_PUBLIC_URL`, which links reviewer and @mention emails to the Admin UI.
- **Admin UI, Forms** (under Content):
  - a list with status, responses and last response; a template gallery; blank forms; duplicate; JSON import and export; delete with typed confirmation;
  - a three-pane builder: a searchable palette with saved presets; a drag-and-drop canvas on a 12-column grid (reorder, move between pages, drag to resize, duplicate, delete); page and ending rails; and an inspector with General, Options (bulk paste, scores), Rules, Logic (nested condition builder) and Advanced tabs;
  - undo and redo, draft autosave, live desktop and mobile preview through `@loomwork-cms/forms`, publish with inline definition errors, version history with a field-level diff and restore, and keyboard shortcuts plus a keyboard alternative for every drag.
- **Admin UI, pipeline designer:** a visual designer with branch lanes, review steps with approve and reject exits, a step palette, a side panel per step with a merge-tag picker, validation on the canvas, and a dry run in the browser.
- **Admin UI, entries:**
  - an inbox with filters, search, bulk actions, star and read state, and CSV/JSON export;
  - entry detail with answers, timeline, notes, workflow fields, review decisions, resend, rerun and a print view.
- **Admin UI, reports and settings:**
  - reports with KPI tiles, submissions over time, a completion funnel and accessible SVG charts per question;
  - settings for workflow, spam, limits and scheduling, confirmation and integrations.
- **Admin UI proxy:** `/api/forms` forwards to `/v2/admin/forms` with role checks (Viewer reads, Editor changes, Admin deletes) and the `X-Loomwork-Actor` header. The Admin UI's dev, build, type-check, CI and Docker steps build the form engine first.

#### Spec 052 - Launch, live demos (in progress)

- **Forms API**: `POST /v2/forms/:form/submissions/` (read key) stores contact and other submissions (`FormSubmission`; no IP stored), verifies Cloudflare Turnstile when `TURNSTILE_SECRET_KEY` is set, drops honeypot (`website`) submissions silently, limits each IP to 5 per 10 minutes, and emails the environment's `settings.forms.notify_to` (or `FORMS_NOTIFY_TO`) through Resend (`RESEND_API_KEY`, `FORMS_FROM`) with Reply-To set to the sender; failed sends are recorded, not fatal. `GET /v2/admin/forms/submissions/` (write key) lists them
- **Client support**: `forms.submit()` in `@loomwork-cms/client`, `Forms.SubmitAsync()` in `Loomwork.Client`
- **robots.txt rules**: `settings.site.robots.rules` (Allow/Disallow paths per user agent, merged into that agent's group) and `robots.extra` (verbatim lines, control characters stripped); `noindex` still wins

- **CLA check** (`.github/workflows/cla.yml`, `scripts/cla-check.mjs`): every commit author in a pull request must be a maintainer, a bot, listed in `.github/cla-signatures.json`, or sign with the line from `CLA.md` (their own @username) in the description; unlinked commit authors fail. Tests in `scripts/tests/cla-check.test.mjs`
- **Licensing documents**: `LICENSING.md` (which folder is under which license and what that means for users), `COMMERCIAL.md` (commercial license for those who can't meet the AGPL), `CLA.md` (draft contributor license agreement, signed by a line in the first pull request; also in the PR template) and `TRADEMARKS.md` (use of the Loomwork name and logo). Copyright holder and licensor: Brent Ferree; contact info@loomwork.link
- **Source code link in the Admin UI** (AGPL-3.0 section 13): the sidebar links to the source, `NEXT_PUBLIC_LOOMWORK_SOURCE_URL` (build arg; `LOOMWORK_SOURCE_URL` in the root compose file) points it at a modified version's repository; non-http(s) values fall back to upstream
- **Starter kits: aspnetcore** (`starters/aspnetcore`): ASP.NET Core Razor Pages site for .NET 8 and .NET 11 on `Loomwork.Client`; schema-driven pages, sections, collections, blog, FAQ and locales; head tags from the `seo` block; output caching with tag eviction from a signed revalidation webhook; cookie-gated server-side preview; CMS redirects; proxied robots, sitemaps, llms and RSS; renderer tests over all five sample sets and live smoke tests; Dockerfile

#### Starter kits: Next.js, Astro
- **`starters/nextjs`** (Next.js 16 App Router): ISR with on-demand revalidation from a signed webhook (`revalidateTag`/`revalidatePath`), draft preview with `draftMode` (write key server-only), redirects and locale routing in `proxy.ts`, `generateMetadata` from the `seo` block, `next/image`, Dockerfile (standalone)
- **`starters/astro`** (Astro 6): static by default (`dist/_redirects` from Loomwork redirects, rebuild on webhook documented); `LOOMWORK_ADAPTER=node` adds on-request rendering with an in-memory cache, preview, a verified revalidation webhook that can trigger a build hook, and redirect middleware; secrets via `astro:env`; `astro:assets` responsive images; Dockerfile (Node server)
- Both render any sample set without code changes: content model discovered from the API, field types inferred from values, the 8 core section components plus generic rendering for others, FAQ, blog with pagination and category/tag/author listings, posts with author card and related posts, generic page types and collections, localized routes with a language switcher; `<head>` entirely from the `seo` block; `robots.txt`, sitemaps, `llms.txt`, `llms-full.txt` and `rss.xml`; light/dark, WCAG AA, no CSS framework
- Shared framework-neutral core (`src/lib/loomwork/`), unit tests over all 5 sample sets, a smoke test against the live demo, screenshots; root scripts `starters:test`, `starters:nextjs`, `starters:astro`

#### Starter kits: Nuxt, SvelteKit
- `starters/nuxt` (Nuxt 4, SSR on port 4200) and `starters/sveltekit` (SvelteKit 3, Svelte 5, adapter-node on port 4201): schema-driven sites that render any Loomwork environment, including all five sample sets, without code changes
- Routes from content: page type and collection `url_pattern`s (detail routes, parent listings, `#` anchors shown inline), the site's posts pattern (blog index with pagination, category, tag and author archives), a `/collections/<key>` fallback, and `/<locale>/` routes with a language switcher from `seo.alternates`; navigation built from the home, landing, FAQ and contact pages and the blog
- Components for the eight core sections, the hero, contact page, posts (author card, terms, related posts) and cards, plus a generic renderer for every field type (text, rich text, number, date, dropdown, boolean, media, reference, repeater, component, component picker)
- `<head>` from the resolved `seo` block via `headTags()` (`useHead` / `<svelte:head>`); robots.txt, sitemap index and child sitemaps, llms.txt, llms-full.txt and rss.xml proxied with the base URL swapped for `SITE_URL`; CMS redirects (including 410) in server middleware / `hooks.server`
- Draft preview with a signed httpOnly cookie and the write key kept server-side; `/api/revalidate` verifies the webhook HMAC and purges the in-memory stale-while-revalidate cache
- Unit tests over all five sample sets through a fake API (loader, routing, sections, components), smoke tests against the demo API (status, title, canonical, og:image, JSON-LD, no write key in HTML, JS or build), Playwright screenshots (light/dark, desktop/mobile), Dockerfiles and deploy notes
- Root scripts `pnpm starters:test`, `pnpm starters:build`, `pnpm starters:smoke`; `starters/*` added to the pnpm workspace

#### Spec 039 - SEO, Social Sharing, Structured Data and AEO
- **Data**: nullable `seo` JSON on page, post and collection item versions (localized, versioned, carried forward and restored with content); `Redirect` model; site settings in `Organization.settings.site`; per-type `schema.seo` on page types and collections (now kept by the admin schema routes); migration `20261218000000_seo_redirects`
- **resolveSeo**: a pure function from site settings, type config, item, raw `seo`, locale and alternates to a block with title, description, canonical, robots, answer, Open Graph, X card, hreflang alternates, JSON-LD (WebSite with SearchAction, Organization or local business, BreadcrumbList, the main node with `json_ld_map`, BlogPosting with author and publisher, FAQPage, HowTo, extra nodes) and ready-to-render `meta_tags` and `link_tags`
- **Delivery**: pages, posts and collection items (single and list) return `seo` and raw `seo_fields` (collection items in `meta`, so they can't collide with a field); `?seo=0` omits them; `?format=md` returns a page or post as Markdown
- **Writes** accept `seo` (Zod-validated: titles 255, descriptions 500, up to 50 FAQ entries, http(s) URLs); `null` clears a key. Pages and posts accept a new `slug`: a published item that moves gets a 301 from each locale's old path, and existing redirects are re-pointed so they never chain
- **Public routes** (read key): `/v2/seo/site/`, `robots.txt` (site noindex, AI crawler rules, sitemap), `llms.txt`, `llms-full.txt`, `sitemap.xml` (index) and `sitemaps/{pages|posts|<collection>}.xml` (lastmod, hreflang alternates, images), `redirects/` (with `?path=` lookup that counts hits)
- **Admin routes**: `GET|PUT /v2/admin/seo/site/`, `GET /v2/admin/seo/audit/` (missing and duplicate titles and descriptions, length, alt text, sharing image, noindex in production, broken internal links, orphan pages, incomplete structured data), `/v2/admin/redirects/` CRUD; internal `PUT /v2/internal/organizations/:id/site-defaults`
- **Packages** (spec 050, additive): `versions[].seo`, optional `site` (merged on import, never replacing the target's `base_url`), `redirects` as a new kind; media URL rewriting covers both
- **Admin UI**: SEO tab in the page, post and collection item editors (fields with counters, desktop and mobile search preview, Facebook/LinkedIn, X and Slack share previews, checklist, FAQ and how-to editors, generate description and answer from the content); Settings → SEO (site, organization, AI crawlers, llms.txt, robots.txt and llms.txt previews); Settings → Redirects; SEO audit page linking to each editor
- Non-production environments default to noindex: provisioning sets it unless the environment already has a value

#### Marketing kit
- `marketing/`: launch kit for spec 038 section L: positioning, messaging and boilerplate; launch blog post and four technical deep dives (SEO/AEO held until spec 039 ships); X, LinkedIn, Reddit, Show HN, Product Hunt and dev.to drafts; a two-week launch calendar; launch and onboarding emails; press kit with a founder-quote placeholder; 90-second demo script and storyboard with a 5-minute walkthrough outline
- Social and OG images (1200×630, 1080×1080, 1500×500, 1270×760) as SVG sources and PNGs, generated from the brand tokens and mark by `marketing/tools/render-assets.mjs` (sharp)
- All copy is a draft for owner review; nothing has been posted, and owner inputs are marked `[[OWNER: …]]`

#### Marketing website and developer guide
- `website/`: Astro static site for loomwork.link with Home, Features, Starters, Pricing, Blog, Community and 404 pages, in the Loomwork brand (Weave mark, palette, self-hosted Space Grotesk and Inter), light and dark themes (system default, toggle, no flash), responsive layouts and 44px touch targets
- Developer guide under `/docs` (18 Markdown pages: quick start, concepts, content modeling, delivery API with curl, TypeScript and .NET examples, API reference, SEO rendering, sitemaps/robots/llms.txt/redirects, webhooks, preview, localization, media and storage, environments and keys, backups, workflow and scheduling, deploying, security, contributing) with sidebar, on-page navigation, Pagefind search and copy buttons on code blocks
- Site SEO: per-page title, description and canonical; Open Graph and X cards with 1200×630 share images generated at build time (opentype.js + sharp, no system fonts); JSON-LD (Organization, WebSite, SoftwareApplication, BreadcrumbList, TechArticle, BlogPosting); sitemap, robots.txt, `llms.txt`, `llms-full.txt` and an RSS feed
- Launch blog post
- `website/tests/dist.test.mjs`: checks the built site (head tags, JSON-LD, internal links and fragments, sitemap coverage, text outputs, and that no other CMS products are named)
- Root scripts `pnpm website:dev`, `pnpm website:build` and `pnpm website:test`; `website` added to the pnpm workspace; reviewed license exceptions for the OFL-licensed brand fonts

#### Deployment templates
- `deploy/README.md`: choosing a target (effort, rough cost ranges, managed vs self-managed), the common architecture, a reference of every environment variable, media storage requirements, a security checklist, the migration/bootstrap/upgrade order, backups, observability, and app changes that would simplify deployments
- `deploy/docker-host/`: production compose for a single VM with Caddy (automatic HTTPS; `/v2/internal/*` and `/metrics` blocked on the API host), one PostgreSQL server with two databases, password-protected Valkey, no published data ports, healthchecks, resource limits, log rotation; `generate-secrets.sh`, `backup.sh` and a step-by-step Ubuntu guide
- `deploy/azure/`: Bicep + Azure Developer CLI template: VNet-integrated Container Apps (internal-only API behind a public gateway, Admin UI, worker, Valkey), migration and bootstrap Container Apps Jobs, private PostgreSQL Flexible Server, Blob Storage with a public `media` container, Key Vault secrets via managed identity, ACR remote builds, Log Analytics
- `deploy/aws/`: OpenTofu/Terraform module: VPC (or existing subnets), ECS Fargate services and one-off task definitions, ALB with HTTPS and rules that block `/v2/internal/*` and `/metrics`, RDS PostgreSQL, ElastiCache (Valkey), public-read S3 media bucket, Secrets Manager, ECR, CloudWatch logs
- `deploy/gcp/`: OpenTofu/Terraform module: Cloud Run (internal-only API, public gateway and Admin UI, worker pool), Cloud Run jobs for migrations and bootstrap, Cloud SQL PostgreSQL, Memorystore, Cloud Storage via the S3 API, Secret Manager, Artifact Registry
- `deploy/render/render.yaml` (Blueprint), `deploy/fly/` (`fly.toml` per app) and `deploy/railway/` (guide)
- `deploy/gateway/`: Caddy image that keeps `/v2/internal/*` and `/metrics` private on platforms that cannot block paths
- `deploy/images/release.Dockerfile`: worker image that also migrates both databases and runs the bootstrap (`loomwork-release migrate|bootstrap`), for platforms that cannot select a Dockerfile build target

#### Demo stack for starters
- `pnpm demo [sample-set]` (`scripts/demo-stack.sh`): isolated stack with a sample content set loaded into the Demo tenant's Development environment; writes the starter settings to `.env.demo`. `pnpm demo:down` removes it.
- `admin/scripts/environment-keys.ts`: print an environment's keys for local tooling

#### Deployment support in the API
- `REDIS_URL` supports `rediss://` (TLS), ACL usernames, URL-encoded passwords, database numbers and IPv6 hosts (resolves both address families)
- `TRUST_PROXY` (true, hop count or CIDR list) so rate limits see real client IPs behind a proxy

#### One-command local run
- Root `docker-compose.yml`: `docker compose up` runs the whole product with no cloud accounts: PostgreSQL (content + admin), Valkey, Azurite, migrations, CMS API, job worker and Admin UI, with healthchecks and ordered startup; every host port is configurable and there are no fixed container names, so `-p <name>` runs isolated copies
- Production Docker images: `api/Dockerfile` (Node 22 alpine, non-root; `runtime` target for API and worker, `migrate` target) and `admin/Dockerfile` (Next.js standalone server; `tools` target for migrations and bootstrap); repo-root `.dockerignore`
- First-run bootstrap (`pnpm --filter admin bootstrap`, run by the `bootstrap` service): idempotently creates a super admin (generated password printed once, or `LOOMWORK_ADMIN_EMAIL` / `LOOMWORK_ADMIN_PASSWORD`) and, on a fresh install, a "Demo" tenant whose Development, Staging and Production environments are provisioned in the API with working keys
- Root `README.md` with a quick start; root `.env.example` documents the compose settings and which secrets must be overridden outside local use
- Root scripts `pnpm docker:all` / `pnpm docker:all:down`

#### Sample content sets
- Five complete sample sets in `samples/` for fictional businesses, all text written for Loomwork and released under CC0: **Ember & Oak Coffee** (roaster: shop, brew guides with HowTo, cafés with opening hours, French translations), **Wayfarer Journal** (travel magazine: long-form stories, destinations with coordinates and galleries, day-by-day itineraries), **Relay** (SaaS: features, pricing, changelog, guides, customer stories, compare by category; doubles as a template for Loomwork's own site), **Harbor Table** (restaurant: menu with dietary flags, events, chefs, reservations with Restaurant JSON-LD) and **Northlight Studio** (agency: case studies, services, team, testimonials, careers)
- About 330 content items across the sets (75 pages, 63 posts, 227 collection items), each version with a full spec 039 `seo` object; every type has `schema.seo`; each set has `site` settings and redirects
- A shared core schema (`home`, `landing-page`, `contact-page`, section components, `faqs`) so starter kits can render any set
- 377 media files: CC0/public-domain photos (credited in each set's `media/CREDITS.md` and `credits.json`) and generated logos, share images, avatars, icons, product mockups, maps and portfolio pieces
- Tooling in `samples/tools/`: `pnpm samples:build` (sources to Loomwork packages in `samples/dist/`, media inline), `pnpm samples:load` (import through `POST /v2/admin/import/`, with `--mode` and `--dry-run`), `pnpm samples:test` (references, field schemas, media, SEO, lengths, credits), `pnpm samples:graphics`, `pnpm samples:media`, and an Openverse photo search with contact sheets
- DB test `api/tests/db/samples.db.test.ts`: every built pack imports with no warnings and the expected counts, and no placeholder media URL remains

#### Admin UI: Loomwork branding and dark mode
- Loomwork mark and wordmark in the sidebar and sign-in pages; `Loomwork` page titles; app icon as favicon
- Brand palette (Ink, Warp indigo, Weft saffron, Linen) as the light theme and a Night-based dark theme; Space Grotesk headings, Inter body
- Dark mode works: the theme provider is now mounted (it never was), with a light/dark/system toggle in the header
- The saved colour mode (profile or toggle) is applied on sign-in (`ThemeSync`) and by the profile page

#### `Loomwork.Client` (.NET client library)
- Typed client for .NET 8+ (pages, posts, collections, taxonomy, SEO endpoints), `LoomworkException`, `GetOrNullAsync`, `AddLoomworkClient()` for ASP.NET Core DI
- `HeadTags.Render(seo)`: HTML-encoded head tags with safely escaped JSON-LD

#### `@loomwork-cms/client` (TypeScript client library)
- Typed, dependency-free client for pages, posts, collections, authors, categories, tags, SEO endpoints and feeds; locale/preview/levels defaults; `LoomworkError`; `getOrNull`
- `headTags()` / `renderHeadTags()` turn an item's `seo` block into `<head>` elements, with JSON-LD escaped so content can't break out of the script tag

#### Spec 050 - Content Export, Backup and Restore (Admin UI)
- **Backups & transfer** page (Settings → Backups): create backups (optionally with media), download, restore with a dry-run preview, delete; export everything or a selection; import any package with a preview and a choice of merge, add only or replace
- **Export** button on page, post and collection item editors downloads that item with its dependencies
- Replaces the earlier environment backups, which stored no content and had no restore

#### Spec 050 - Content Export, Backup and Restore (API)
- One portable format, the Loomwork package (v1), for full, selective and per-item exports; content refers to content by slug/key, so packages import into any environment
- `POST /v2/admin/export/`: everything, a selection (`page:<type>/<slug>`, `post:<slug>`, `collection_item:<key>/<ref>`, whole kinds), or one item, always with its dependencies (page types, collections, authors, categories, tags, referenced media); media inline (base64) or by reference
- `POST /v2/admin/import/`: modes `merge`, `skip_existing`, `replace`; `dry_run`; transactional; media re-uploaded and every URL rewritten; collection item references remapped
- Stored backups (`/v2/admin/backups/`): create, list, download, restore (replace by default), delete; gzipped in the content database (`ContentBackup`), not public storage

#### Dashboard overview
- API: `GET /v2/admin/overview/` returns the environment's content counts (total and published) and its most recent changes
- Admin UI dashboard shows live counts and recent activity; the counts were hard-coded zeros before

#### Spec 041 - Storage Adapters
- Pluggable media storage (`api/src/shared/storage/`): Azure Blob driver and S3-compatible driver, selected by `STORAGE_DRIVER`
- Azurite (Azure Blob emulator) in all Docker Compose files; local uploads now work without a cloud account
- Legacy `R2_*` settings keep working through the S3 driver

#### Spec 049 - Environment Provisioning and Content Isolation
- Every Admin UI environment is its own organization in the CMS API, so content is now isolated per tenant and environment
- API: internal provisioning routes `/v2/internal/organizations/...` (shared-secret auth, `PROVISIONING_SECRET`); `Organization.externalId`
- Admin UI: keys are sealed with AES-256-GCM (`KEY_ENCRYPTION_SECRET`) and registered with or revoked in the API across their whole lifecycle (create, rotate, set, revoke, expire, delete environment)
- `pnpm --filter admin provision:backfill` provisions environments created earlier and revokes legacy unregistered keys
- Admin UI database now has migrations (`20261217000000_init`, `..._api_key_encrypted`); Prisma 7 config with datasource URL

#### Open source packaging
- GitHub Actions CI: type checks, API unit and database tests (PostgreSQL service), Admin UI tests, script tests, license audit, production builds
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue and pull request templates
- MIT `LICENSE`; `license` fields in all packages
- `pnpm license:audit`: dependency license audit with reviewed exceptions (`scripts/license-exceptions.json`)

#### Testing

- Admin UI end-to-end tests (Playwright, `pnpm test:e2e`) against an isolated Docker stack: sign-in and branding, dark mode, import with preview, environment isolation, backups, per-item export, media upload; any uncaught page error fails a test
- Database-backed tests refuse to run unless the database name ends in `_test`; the client is loaded only after the test URL is set
- Database-backed tests (`pnpm --filter api test:db`) against a real PostgreSQL test database, migrated per run and cleared per test

#### Spec 038 - Open Source Launch Roadmap (planning)
- Product named **Loomwork** (loomwork.link)
- `brand/`: Weave mark (light and dark), app icon, alternative concepts, `tokens.json`/`tokens.css`, brand guide
- `specs/038-open-source-launch-roadmap.md`: features, phases and follow-up specs 039-048 for SEO/AEO/JSON-LD, sharing, Azurite storage, client SDKs, five starter kits, sample content, MIT packaging, cloud deployment and marketing

#### Admin route access with API keys
- `adminAuth` middleware (`api/src/shared/middleware/admin-auth.ts`): admin routes accept an environment API key as well as an admin JWT. A write key acts as ADMIN and a read key as VIEWER, scoped to the key's organization. Applied to `/v2/admin/collections`, `/v2/admin/page-types` and `/v2/admin/webhooks` (webhooks still need ADMIN, so only a write key works).

#### Spec 028 - Development Environment Setup
- Monorepo structure with pnpm workspaces
- Root `package.json` with workspace scripts (dev, build, test, docker commands)
- `pnpm-workspace.yaml` configuration for api, admin, and packages
- Root `.env.example` with port configuration
- `.gitignore` for Node.js/TypeScript projects

**API Package (`api/`)**
- `package.json` with Fastify, Prisma, BullMQ, and test dependencies
- `tsconfig.json` with strict TypeScript configuration
- `.env.example` with API-specific environment variables
- Basic Prisma schema placeholder
- Vitest configuration for testing
- ESLint configuration

**Admin UI Package (`admin/`)**
- `package.json` with Next.js, shadcn/ui, BetterAuth dependencies
- `tsconfig.json` for Next.js App Router
- `.env.example` with Admin-specific environment variables
- Next.js configuration with App Router
- Tailwind CSS configuration with shadcn/ui theme
- Basic app layout and home page
- Prisma schema placeholder for admin database
- `scripts/create-admin.ts` for super admin bootstrap CLI
- Vitest configuration for React testing

**Shared Package (`packages/shared/`)**
- Port checking utilities (`isPortAvailable`, `findAvailablePort`)
- Unit tests for port utilities

**Docker Configuration (`docker/`)**
- `docker-compose.yml` for development (PostgreSQL x2, Redis)
- `docker-compose.preview.yml` for separate preview instance
- PostgreSQL init scripts for content and admin databases

**Scripts**
- `scripts/setup.sh` for first-time environment setup

#### Spec 001 - Project Setup and Architecture
- Fastify application with plugin architecture (`src/app.ts`)
- Environment configuration with Zod validation (`src/config/env.ts`)
- Application constants (`src/config/constants.ts`)
- Unified config loader (`src/config/index.ts`)

**Shared Infrastructure (`src/shared/`)**
- Prisma client wrapper with connection utilities (`shared/database/`)
- API error classes with factory methods (`shared/errors/api-error.ts`)
- Global error handler for Fastify (`shared/errors/error-handler.ts`)
- Request context middleware (`shared/middleware/request-context.ts`)
- Pagination types and utilities (`shared/types/pagination.ts`)
- Common API types and schemas (`shared/types/api.ts`)
- Slug generation utilities (`shared/utils/slug.ts`)
- Date utilities (`shared/utils/date.ts`)

**Modules Structure (`src/modules/`)**
- Base module types and patterns (`modules/base.types.ts`)
- Module registration plugin (`modules/index.ts`)
- Module pattern documentation (`modules/README.md`)

**Jobs Placeholder (`src/jobs/`)**
- Job queue constants for future implementation

**Plugins Configured**
- @fastify/cors - Cross-origin resource sharing
- @fastify/helmet - Security headers
- @fastify/rate-limit - Rate limiting with custom error responses
- @fastify/sensible - Sensible defaults
- @fastify/swagger - OpenAPI 3.1 specification
- @scalar/fastify-api-reference - API documentation UI at `/docs`

**Endpoints**
- `GET /health` - Health check endpoint
- `GET /docs` - OpenAPI documentation (Scalar UI)
- `GET /docs/json` - OpenAPI spec as JSON
- `GET /` - Redirect to docs
- `GET /v2/` - API v2 root endpoint

**Tests**
- Environment configuration tests (6 tests)
- Slug utility tests (10 tests)
- Health endpoint integration tests (5 tests)

#### Spec 002 - Database Schema
**Prisma Schema (`prisma/schema.prisma`)**
- Complete database schema with all CMS models
- Organization model for multi-tenancy
- User model with role-based access (OWNER, ADMIN, EDITOR, VIEWER)
- ApiToken model for API authentication (READ/WRITE tokens)
- PageType model for page schema definitions
- Page and PageVersion models for versioned page content
- Collection and CollectionItem models for collection content
- CollectionItemVersion for versioned collection items
- Post and PostVersion models for blog posts
- Author model for post authors
- Category and Tag models with many-to-many relations
- PostCategory and PostTag junction tables
- Media model for Cloudinary assets
- Webhook and WebhookDelivery models for webhook management
- Full-text search preview feature enabled
- Comprehensive indexes for query optimization
- Soft delete support (deletedAt field) on content models
- JSONB fields for flexible schema storage

**Database Migrations**
- Initial migration SQL generated (`prisma/migrations/20240101000000_initial/`)
- Creates all tables, enums, indexes, and foreign keys

**Seed Script (`prisma/seed.ts`)**
- Demo organization with settings
- Admin user account
- Read and write API tokens (demo-read-token, demo-write-token)
- Landing page type with field schema
- Sample pages (home, about)
- FAQ collection with sample items
- Sample authors (Jane Doe, John Smith)
- Categories (Tutorials, News, Best Practices)
- Tags (JavaScript, TypeScript, API, CMS)
- Sample blog posts with categories and tags
- Demo webhook configuration

**Database Utilities (`src/shared/database/`)**
- Soft delete helpers (`excludeDeleted`, `onlyDeleted`, `getSoftDeleteTimestamp`)
- Version query helpers (`getVersionWhere`, `orderByLatest`, `includeLatestVersion`)
- Transaction utilities (`withTransaction` with retry logic, `batchOperation`)

#### Spec 003 - Authentication System
**Token Utilities (`src/shared/auth/token.ts`)**
- `generateApiToken(type)` - Generates prefixed API tokens (cms_read_, cms_write_)
- `hashToken(token)` - SHA-256 hashing for secure storage
- `getTokenType(token)` - Extracts token type from prefix
- `isValidTokenFormat(token)` - Validates token format
- `extractToken(header, query)` - Extracts token from request

**Password Utilities (`src/shared/auth/password.ts`)**
- `hashPassword(password)` - bcrypt hashing with cost factor 12
- `verifyPassword(password, hash)` - bcrypt verification
- `validatePasswordStrength(password)` - Validates minimum 12 characters (NIST guidelines)
- `PASSWORD_MIN_LENGTH` constant (12)

**API Token Middleware (`src/shared/middleware/api-auth.ts`)**
- `apiAuth(requiredType?)` - Middleware for API token authentication
- Supports token from Authorization header or query param
- Validates token format, type, and expiration
- Attaches organization and tokenType to request
- Updates lastUsedAt on successful auth

**JWT Middleware (`src/shared/middleware/jwt-auth.ts`)**
- `jwtAuth(allowedRoles?)` - Middleware for JWT authentication
- Role-based access control (OWNER, ADMIN, EDITOR, VIEWER)
- `createJwtPayload(userId, orgId, role)` - Creates JWT payload
- `JWT_EXPIRES_IN` constant (7 days)

**Fastify Type Augmentation (`src/shared/types/fastify.ts`)**
- Extended FastifyRequest with organization, tokenType, user properties

**Admin Auth Routes (`src/modules/admin/auth.routes.ts`)**
- `POST /v2/admin/auth/login` - Login and receive JWT
- `POST /v2/admin/auth/logout` - Logout (client-side token removal)
- `GET /v2/admin/auth/me` - Get current authenticated user
- `POST /v2/admin/auth/password` - Change password (requires current password)
- `POST /v2/admin/auth/register` - Register new organization with owner

**Token Management Routes (`src/modules/admin/tokens.routes.ts`)**
- `GET /v2/admin/tokens` - List organization's API tokens
- `POST /v2/admin/tokens` - Create new API token (returns plain token once)
- `DELETE /v2/admin/tokens/:id` - Revoke/delete API token

**Configuration Updates**
- Added `JWT_SECRET` environment variable (min 32 characters)
- Added `@fastify/jwt` plugin registration
- Added `bcrypt` for password hashing

**Dependencies Added**
- `@fastify/jwt` ^8.0.1
- `bcrypt` ^5.1.1
- `@types/bcrypt` ^5.0.2 (dev)

**Tests (46 new tests)**
- Token utilities tests (16 tests)
- Password utilities tests (10 tests)
- API auth middleware tests (9 tests)
- JWT auth middleware tests (11 tests)
- Admin auth integration tests (9 tests)
- Token management integration tests (10 tests)

#### Spec 004 - Pages API
**Pages Module (`src/modules/pages/`)**

**Types (`pages.types.ts`)**
- `PageWithVersions` - Page with versions included
- `ListPagesOptions`, `GetPageOptions`, `SearchPagesOptions` - Query options
- `CreatePageInput`, `UpdatePageInput` - Mutation inputs
- `PaginatedResult<T>` - Paginated response wrapper
- `PageResponse` - API response format
- `parseSortOrder()` - Parse sort strings (e.g., `-published`)
- `parseFieldFilters()` - Parse `fields.*` query params

**Service (`pages.service.ts`)**
- `list(orgId, pageType, options)` - List pages with pagination, filtering, sorting
- `get(orgId, pageType, slug, options)` - Get single page with reference resolution
- `search(orgId, query, options)` - Full-text search using PostgreSQL
- `create(orgId, input)` - Create new page with version
- `update(orgId, pageType, slug, input)` - Update page (preserves omitted fields)
- `delete(orgId, pageType, slug)` - Soft delete page
- Reference resolution up to 5 levels deep
- Support for Single Pages via `*` wildcard page type

**Routes (`pages.routes.ts`)**
- `GET /v2/pages/search/` - Search pages by query
- `GET /v2/pages/:pageType/` - List pages by type
- `GET /v2/pages/:pageType/:slug/` - Get single page
- `POST /v2/pages/` - Create page (returns 202 Accepted)
- `PATCH /v2/pages/:pageType/:slug/` - Update page (partial)
- `PUT /v2/pages/:pageType/:slug/` - Update page (also partial per spec)
- `DELETE /v2/pages/:pageType/:slug/` - Soft delete (returns 204)
- Trailing slashes required on all endpoints
- Query param authentication supported for read operations

**Features Implemented**
- Page Type filtering (specific type or `*` for single pages)
- Pagination with `page` and `page_size` params
- Locale support via `locale` param
- Preview mode via `preview=1` (includes drafts)
- Reference expansion via `levels` param (1-5)
- Field filtering via `fields.*` query params
- Sorting via `order` param (e.g., `-published`, `fields.date`)
- Soft delete with `deletedAt` timestamp

**Tests (35 new tests)**
- Pages service unit tests (19 tests)
- Pages routes integration tests (16 tests)

#### Spec 005 - Collections API
**Collections Module (`src/modules/collections/`)**

**Types (`collections.types.ts`)**
- `CollectionItemWithVersions` - Item with versions included
- `ListCollectionOptions` - Query options for listing
- `CreateCollectionItemInput`, `UpdateCollectionItemInput` - Mutation inputs
- `CollectionPaginatedResult` - Paginated response with grouped data
- `CollectionItemResponse` - API response format with `meta.id`
- `parseCollectionKeys()` - Parse comma-separated collection keys
- `parseFieldFilters()`, `parseSortOrder()` - Query helpers

**Service (`collections.service.ts`)**
- `list(orgId, collectionKeys, options)` - List items from one or more collections
- `create(orgId, input)` - Create new item with auto-generated numeric ID
- `update(orgId, key, itemId, input, mode)` - Update with PUT (full) or PATCH (partial)
- `delete(orgId, key, itemId)` - Soft delete item
- Multi-collection queries with grouped response
- Field filtering and sorting

**Routes (`collections.routes.ts`)**
- `GET /v2/content/` - List items from multiple collections (keys param required)
- `GET /v2/content/:collectionKey/` - List items from single collection
- `POST /v2/content/` - Create collection item (returns 202 Accepted)
- `PUT /v2/content/:collectionKey/:itemId/` - Full update (replaces all fields)
- `PATCH /v2/content/:collectionKey/:itemId/` - Partial update (preserves omitted)
- `DELETE /v2/content/:collectionKey/:itemId/` - Soft delete (returns 204)
- Trailing slashes required on all endpoints

**Key Differences from Pages**
- Numeric IDs instead of slugs (`meta.id`)
- Response groups items by collection key
- PUT replaces entire item, PATCH is partial
- No components/repeaters support (simpler schema)

**Schema Updates**
- Added `collectionItemCounter` to Organization model
- Added `numericId` to CollectionItem model
- Added unique constraint on `[organizationId, numericId]`

**Tests (22 new tests)**
- Collections service unit tests (11 tests)
- Collections routes integration tests (11 tests)

#### Spec 006 - Blog Posts API
**Posts Module (`src/modules/posts/`)**

**Types (`posts.types.ts`)**
- `PostWithRelations` - Post with author, versions, categories, tags
- `PostPaginatedResult<T>` - Paginated response wrapper
- `PostListItem`, `PostDetail` - Response formats for list and single endpoints
- `PostNavigation` - Next/previous post navigation
- `PostWithNavigation` - Single post response with navigation
- `PostSearchResult` - Search result format
- `ListPostsOptions`, `SearchPostsOptions` - Query options
- `CreatePostInput`, `UpdatePostInput` - Mutation inputs
- `AuthorListItem`, `TaxonomyListItem` - Metadata response formats
- `slugToName()` - Convert slugs to readable names (e.g., "product-updates" → "Product Updates")
- `formatPostListItem()`, `formatPostDetail()` - Response formatters

**Posts Service (`posts.service.ts`)**
- `list(orgId, options)` - List posts with pagination, filtering by author/category/tag
- `get(orgId, slug, locale)` - Get single post with next/previous navigation
- `search(orgId, query, options)` - Full-text search using PostgreSQL weighted vectors
- `create(orgId, input)` - Create new post with author validation
- `update(orgId, slug, input)` - Update post (preserves omitted fields)
- `delete(orgId, slug)` - Soft delete post
- Auto-creation of categories and tags when they don't exist

**Metadata Services (`metadata.service.ts`)**
- `AuthorsService.list(orgId, options)` - List all authors with optional recent_posts
- `AuthorsService.get(orgId, slug, options)` - Get single author
- `CategoriesService.list(orgId, options)` - List all categories with optional recent_posts
- `CategoriesService.get(orgId, slug, options)` - Get single category
- `TagsService.list(orgId, options)` - List all tags with optional recent_posts
- `TagsService.get(orgId, slug, options)` - Get single tag

**Routes (`posts.routes.ts`)**
- `GET /v2/posts/` - List posts with filtering and pagination
- `GET /v2/posts/search/` - Search posts by query
- `GET /v2/posts/:slug/` - Get single post with navigation
- `POST /v2/posts/` - Create post (returns 202 Accepted)
- `PATCH /v2/posts/:slug/` - Update post (partial)
- `DELETE /v2/posts/:slug/` - Soft delete (returns 204)
- `GET /v2/authors/` - List all authors
- `GET /v2/authors/:slug/` - Get single author
- `GET /v2/categories/` - List all categories
- `GET /v2/categories/:slug/` - Get single category
- `GET /v2/tags/` - List all tags
- `GET /v2/tags/:slug/` - Get single tag
- Trailing slashes required on all endpoints
- Query param authentication supported for read operations

**Features Implemented**
- Fixed schema (unlike Pages/Collections)
- Filtering by author_slug, category_slug, tag_slug
- `exclude_body=true` for performance (list endpoint)
- Next/previous post navigation
- Full-text search with weighted ranking (title > summary > body)
- Preview mode via `preview=1` (includes drafts)
- Auto-creation of categories and tags on post creation/update
- `include=recent_posts` for author/category/tag endpoints
- Author must exist before post creation (validated)
- Slug immutable after creation

**Schema Updates**
- Added `featuredImageAlt` field to PostVersion model

**Tests (58 new tests)**
- Posts service unit tests (20 tests)
- Metadata services unit tests (13 tests)
- Posts routes integration tests (25 tests)

#### Spec 007 - Media API (R2 + Imageflow)
**Media Module (`src/modules/media/`)**

**Storage Configuration (`src/config/storage.ts`)**
- `createStorageClient()` - Creates S3Client configured for Cloudflare R2
- `isStorageConfigured()` - Checks if R2 credentials are set
- `getBucketName()` - Returns configured R2 bucket name
- `getPublicUrl()` - Returns R2 public URL base

**Storage Service (`storage.service.ts`)**
- `upload(key, body, contentType)` - Upload file to R2 with PutObjectCommand
- `delete(key)` - Delete file from R2 with DeleteObjectCommand
- `getMetadata(key)` - Get file metadata with HeadObjectCommand
- `getPublicUrl(key)` - Generate public URL for storage key

**Imageflow Service (`imageflow.service.ts`)**
- `generateUrl(imageUrl, options)` - Generate transformation URL
- Supports: width, height, mode (max/crop/pad/stretch), quality, format
- Supports: bgcolor, flip (h/v/hv), rotate (90/180/270)
- URL signing with HMAC-SHA256 for production security
- Querystring-based URL format (simpler than path-based alternatives)

**Media Types (`media.types.ts`)**
- `generateStorageKey(orgId, filename, folder)` - Generate unique R2 object key
- `extractFilenameFromUrl(url)` - Extract filename from external URL
- `getMimeTypeFromExtension(filename)` - Get MIME type from file extension
- `EXTENSION_TO_MIME` mapping for all supported file types
- `TransformOptions` interface for Imageflow transformations
- `MediaDetail` updated with `storage_key` instead of `public_id`

**Media Service (`media.service.ts`)**
- `list(orgId, options)` - List media with pagination, type filter, search
- `get(orgId, mediaId)` - Get single media item
- `uploadFromUrl(orgId, url, options)` - Fetch and upload from external URL
- `uploadBuffer(orgId, buffer, filename, options)` - Upload from multipart
- `delete(orgId, mediaId)` - Soft delete media
- `getTransformationUrl(orgId, mediaId, options)` - Generate Imageflow URL
- Built-in image dimension parsing for JPEG, PNG, GIF, WebP

**Routes (`media.routes.ts`)**
- `GET /v2/media/` - List media assets
- `GET /v2/media/:id/` - Get single media asset
- `GET /v2/media/:id/transform` - Get Imageflow transformation URL
- `POST /v2/media/` - Upload media (multipart or URL)
- `DELETE /v2/media/:id/` - Soft delete media
- Trailing slashes required on all endpoints
- Query param authentication supported for read operations

**Transformation Parameters**
- `w` - Target width
- `h` - Target height
- `mode` - Resize mode: max (fit), crop (fill), pad, stretch
- `quality` - Output quality (1-100)
- `format` - Output format: webp, jpg, png, gif
- `bgcolor` - Background color for padding (hex without #)
- `flip` - Flip: h (horizontal), v (vertical), hv (both)
- `rotate` - Rotation angle: 90, 180, 270

**Configuration Updates**
- Added R2 environment variables: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`
- Added Imageflow environment variables: `IMAGEFLOW_URL`, `IMAGEFLOW_SECURITY_KEY`, `IMAGEFLOW_ALLOW_UNSIGNED`
- Removed Cloudinary configuration

**Schema Updates**
- Renamed `publicId` to `storageKey` in Media model
- Updated index from `publicId` to `storageKey`
- Changed field comments to reflect R2 storage

**Dependencies Changed**
- Added `@aws-sdk/client-s3` ^3.700.0
- Removed `cloudinary` ^2.9.0

**Tests (22 new tests)**
- Media service unit tests (13 tests)
- Imageflow service unit tests (3 tests)
- Media type utilities tests (6 tests)
- Media routes integration tests (16 tests)

#### Spec 008 - Webhooks
**Webhooks Module (`src/modules/webhooks/`)**

**Types (`webhooks.types.ts`)**
- `WebhookEventType` - All supported event types (content.*, media.*, workflow.*)
- `WebhookPayload` - Event payload structure
- `WebhookDeliveryResult` - Delivery attempt result

**Signature Utility (`signature.ts`)**
- `generateSignature(payload, secret)` - HMAC-SHA256 signature generation
- `verifySignature(payload, signature, secret)` - Signature verification
- Timestamp-based replay protection

**Service (`webhooks.service.ts`)**
- `create(orgId, input)` - Create webhook with event subscriptions
- `list(orgId)` - List webhooks with last delivery info
- `get(orgId, webhookId)` - Get single webhook
- `update(orgId, webhookId, input)` - Update webhook configuration
- `delete(orgId, webhookId)` - Delete webhook
- `getDeliveries(orgId, webhookId, options)` - Paginated delivery history
- `testWebhook(orgId, webhookId)` - Send test event
- Auto-disable after 10 consecutive failures

**Routes (`webhooks.routes.ts`)**
- `POST /v2/admin/webhooks/` - Create webhook
- `GET /v2/admin/webhooks/` - List webhooks
- `GET /v2/admin/webhooks/:id/` - Get webhook details
- `PATCH /v2/admin/webhooks/:id/` - Update webhook
- `DELETE /v2/admin/webhooks/:id/` - Delete webhook
- `GET /v2/admin/webhooks/:id/deliveries/` - Delivery history
- `POST /v2/admin/webhooks/:id/test/` - Test webhook

**Tests**
- Webhook routes integration tests (10 tests)

#### Spec 009 - Feeds API
**Feeds Module (`src/modules/feeds/`)**

**Types (`feeds.types.ts`)**
- `FeedOptions` - Category, tag, locale filtering options
- `SitemapEntry` - URL, lastmod, changefreq, priority

**Service (`feeds.service.ts`)**
- `generateRss(orgId, options)` - RSS 2.0 feed with proper XML structure
- `generateAtom(orgId, options)` - Atom 1.0 feed
- `generateSitemap(orgId, options)` - XML Sitemap with priority calculation
- In-memory caching (5-minute TTL)
- Locale-based filtering with fallback
- Dynamic priority based on publish date

**Routes (`feeds.routes.ts`)**
- `GET /v2/feeds/rss/` - RSS 2.0 feed
- `GET /v2/feeds/atom/` - Atom 1.0 feed
- `GET /v2/feeds/sitemap/` - XML Sitemap
- All support category_slug, tag_slug, locale query params

**Dependencies Added**
- `fast-xml-parser` for XML generation

**Tests**
- Feeds service unit tests (21 tests)
- Feeds routes integration tests (18 tests)

#### Spec 010 - Admin Dashboard API
**Admin Module Extensions (`src/modules/admin/`)**

**Organization Routes (`organization.routes.ts`)**
- `GET /v2/admin/organization/` - Get organization settings
- `PATCH /v2/admin/organization/` - Update organization settings

**Users Routes (`users.routes.ts`)**
- `GET /v2/admin/users/` - List organization users
- `POST /v2/admin/users/invite/` - Invite new user
- `DELETE /v2/admin/users/:id/` - Remove user

**Page Types Routes (`page-types.routes.ts`)**
- `GET /v2/admin/page-types/` - List page type schemas
- `POST /v2/admin/page-types/` - Create page type
- `DELETE /v2/admin/page-types/:slug/` - Delete page type

**Collections Routes (`collections.routes.ts`)**
- `GET /v2/admin/collections/` - List collection schemas
- `POST /v2/admin/collections/` - Create collection

**Authors Routes (`authors.routes.ts`)**
- `GET /v2/admin/authors/` - List authors
- `POST /v2/admin/authors/` - Create author
- `DELETE /v2/admin/authors/:slug/` - Delete author

**Tests**
- Admin dashboard integration tests (25 tests)

#### Spec 011 - Async Job Processing
**Jobs Infrastructure (`src/jobs/`)**

**Queue Definitions**
- `bulk/` - Bulk operation processing
- `version-cleanup/` - Version retention cleanup
- `scheduling/` - Content scheduling automation
- `content/` - General content operations
- `search/` - Search indexing
- `webhooks/` - Webhook delivery with retries
- `dead-letter/` - Failed job handling

**Features**
- BullMQ integration with Redis
- Type-safe job definitions
- Configurable retry policies
- Dead letter queue for failed jobs
- Job progress tracking

**Dependencies**
- `bullmq` ^5.x
- `ioredis` ^5.x

**Tests**
- Queue initialization tests (3 tests)
- Job processing tests (15+ tests)

#### Spec 012 - Localization
**Localization Module (`src/modules/localization/`)**

**Types (`localization.types.ts`)**
- `LocaleCode` - ISO 639-1 with optional ISO 3166-1 region
- `TranslationStatus` - missing, draft, published

**Service (`localization.service.ts`)**
- `isValidLocaleCode(code)` - Validate locale format
- `getLocales(orgId)` - List configured locales
- `addLocale(orgId, code)` - Add new locale (append-only)
- `setDefaultLocale(orgId, code)` - Change default locale
- `getPageTranslationStatus(orgId, pageId)` - Translation progress
- `getPostTranslationStatus(orgId, postId)` - Translation progress
- `getCollectionItemTranslationStatus(orgId, itemId)` - Translation progress

**Admin Routes (`locales.routes.ts`)**
- `GET /v2/admin/locales/` - List locales
- `POST /v2/admin/locales/` - Add locale
- `PATCH /v2/admin/locales/default/` - Set default

**Tests**
- Localization service unit tests (12 tests)

#### Spec 013 - Version History
**Versions Module (`src/modules/versions/`)**

**Types (`versions.types.ts`)**
- `VersionStatus` - DRAFT, PUBLISHED, RESTORED, SUPERSEDED
- `VersionComparison` - Field-level change detection
- `VersionMetadata` - Change summary, changed fields

**Service (`versions.service.ts`)**
- `list(orgId, contentType, contentId, options)` - List versions with filters
- `get(orgId, contentType, contentId, versionNumber)` - Get specific version
- `compare(orgId, contentType, contentId, v1, v2)` - Compare two versions
- `restore(orgId, contentType, contentId, versionNumber, options)` - Restore version
- Deep equality checking for field changes
- Tracks added, modified, removed fields

**Routes (`versions.routes.ts`)**
- `GET /v2/content/:contentType/:contentId/versions/` - List versions
- `GET /v2/content/:contentType/:contentId/versions/compare/` - Compare versions
- `GET /v2/content/:contentType/:contentId/versions/:versionNumber/` - Get version
- `POST /v2/content/:contentType/:contentId/versions/:versionNumber/restore/` - Restore (202)

**Tests**
- Version service unit tests
- Version routes integration tests

#### Spec 014 - Content Scheduling
**Scheduling Module (`src/modules/scheduling/`)**

**Types (`scheduling.types.ts`)**
- `ScheduleType` - ONE_TIME, RECURRING, EMBARGO
- `ScheduleStatus` - PENDING, ACTIVE, INACTIVE, COMPLETED, CANCELLED
- `RecurringRule` - Frequency, days, months, time windows

**Service (`scheduling.service.ts`)**
- `create(orgId, contentType, contentId, schedule)` - Create/update schedule
- `get(orgId, contentType, contentId)` - Get current schedule
- `cancel(orgId, contentType, contentId)` - Cancel schedule
- `list(orgId, options)` - List all scheduled content
- `calculateNextExecution(schedule)` - Calculate next run time
- Timezone conversion via Intl API
- Window-based scheduling (business hours, etc.)

**Routes (`scheduling.routes.ts`)**
- `POST /v2/content/:contentType/:contentId/schedule/` - Create schedule (202)
- `GET /v2/content/:contentType/:contentId/schedule/` - Get schedule
- `DELETE /v2/content/:contentType/:contentId/schedule/` - Cancel (202)
- `GET /v2/schedules/` - List all schedules

**Features**
- One-time publish/unpublish
- Recurring rules (daily, weekly, monthly, yearly)
- Time windows (start/end times)
- Embargo support
- IANA timezone support

#### Spec 015 - Content Workflow
**Workflow Module (`src/modules/workflow/`)**

**Types (`workflow.types.ts`)**
- `WorkflowStage` - Name, allowed roles, actions, notifications
- `WorkflowInstance` - Content assignment tracking
- `WorkflowAction` - approve, reject, request_changes, skip, reassign, cancel

**Service (`workflow.service.ts`)**
- `createWorkflow(orgId, definition)` - Create workflow definition
- `listWorkflows(orgId)` - List workflow definitions
- `updateWorkflow(orgId, workflowId, updates)` - Update workflow
- `deleteWorkflow(orgId, workflowId)` - Delete (if no active instances)
- `startWorkflow(orgId, contentType, contentId, workflowId)` - Start instance
- `getWorkflowStatus(orgId, contentType, contentId)` - Get status
- `performAction(orgId, contentType, contentId, action, comment)` - Execute action
- `reassign(orgId, contentType, contentId, userId)` - Reassign current stage
- `cancelWorkflow(orgId, contentType, contentId)` - Cancel instance
- `getMyAssignments(userId, orgId)` - User's pending assignments

**Routes (`workflow.routes.ts`)**
- `GET /v2/workflows/` - List definitions
- `POST /v2/workflows/` - Create definition (201)
- `PATCH /v2/workflows/:workflowId/` - Update definition
- `DELETE /v2/workflows/:workflowId/` - Delete definition
- `POST /v2/content/:contentType/:contentId/workflow/start/` - Start (201)
- `GET /v2/content/:contentType/:contentId/workflow/` - Get status
- `POST /v2/content/:contentType/:contentId/workflow/action/` - Perform action (202)
- `POST /v2/content/:contentType/:contentId/workflow/reassign/` - Reassign (202)
- `POST /v2/content/:contentType/:contentId/workflow/cancel/` - Cancel (202)
- `GET /v2/workflows/my-assignments/` - User assignments

#### Spec 016 - Preview URLs
**Preview Module (`src/modules/preview/`)**

**Types (`preview.types.ts`)**
- `PreviewAccessType` - PUBLIC, LOGIN_REQUIRED, EMAIL_ALLOWLIST
- `PreviewFeedback` - approved, changes_requested, neutral
- `PreviewView` - Viewer tracking with email, user, IP

**Service (`preview.service.ts`)**
- `create(orgId, contentType, contentId, options)` - Create preview link
- `list(orgId, contentType, contentId)` - List preview links
- `get(previewId)` - Get preview details with analytics
- `revoke(orgId, previewId)` - Revoke preview link
- `verifyEmailAccess(token, email)` - Request verification code
- `verifyCode(token, code)` - Verify email code
- `submitFeedback(token, feedback, comment)` - Submit reviewer feedback
- 6-digit verification codes (15-minute expiry)
- Default 7-day expiry (max 30 days)

**Routes (`preview.routes.ts`)**
- `POST /v2/content/:contentType/:contentId/preview/` - Create preview (201)
- `GET /v2/content/:contentType/:contentId/preview/` - List previews
- `GET /v2/preview/:previewId/` - Get preview details
- `DELETE /v2/preview/:previewId/` - Revoke preview
- `GET /preview/:token` - Access preview (public)
- `POST /preview/:token/verify-email/` - Request code
- `POST /preview/:token/verify-code/` - Verify code
- `POST /preview/:token/feedback/` - Submit feedback

#### Spec 017 - Bulk Operations
**Bulk Module (`src/modules/bulk/`)**

**Types (`bulk.types.ts`)**
- `BulkOperationType` - 14+ operation types
- `BulkOperationStatus` - PENDING, IN_PROGRESS, COMPLETED, FAILED, PARTIALLY_COMPLETED, CANCELLED
- `BulkOperationResult` - Per-item results

**Supported Operations**
- `publish` - Publish multiple items
- `unpublish` - Unpublish multiple items
- `delete` - Soft delete items
- `hard_delete` - Permanently delete
- `update_fields` - Bulk field updates
- `add_tags` - Add tags to posts
- `remove_tags` - Remove tags from posts
- `add_categories` - Add categories to posts
- `change_author` - Change post author
- `export` - Export to JSON/CSV
- `duplicate` - Duplicate items
- `move_locale` - Move to different locale
- `workflow_submit` - Submit to workflow

**Service (`bulk.service.ts`)**
- `create(orgId, operation)` - Queue bulk operation
- `list(orgId, options)` - List operations with pagination
- `get(orgId, operationId)` - Get operation status
- `cancel(orgId, operationId)` - Cancel in-progress operation
- Per-operation rate limits (25-500 items)
- Progress tracking
- Partial completion handling

**Routes (`bulk.routes.ts`)**
- `POST /v2/bulk/` - Create operation (202)
- `GET /v2/bulk/` - List operations
- `GET /v2/bulk/:operationId/` - Get status
- `POST /v2/bulk/:operationId/cancel/` - Cancel (202)

**Tests**
- Bulk service unit tests (30+ tests)

#### Spec 018 - Monitoring & Observability
**Monitoring Module (`src/modules/monitoring/`)**

**Types (`monitoring.types.ts`)**
- `HealthStatus` - healthy, degraded, unhealthy
- `DependencyHealth` - Database, Redis status
- `MetricType` - counter, gauge, histogram

**Service (`monitoring.service.ts`)**
- `liveness()` - Lightweight liveness check
- `readiness()` - Comprehensive dependency checks
- `getMetrics()` - Prometheus-format metrics

**Metrics Tracked**
- HTTP: Duration, request count, active connections
- Database: Query duration, query count, pool connections
- Redis: Command duration
- BullMQ: Jobs processed, job duration, queue depth
- Business: Content operations, API requests, webhook deliveries

**Routes (`monitoring.routes.ts`)**
- `/health/live` - Liveness probe (Kubernetes)
- `/health/ready` - Readiness probe
- `/metrics` - Prometheus metrics endpoint

**Tests**
- Health check integration tests (8 tests)

---

### Admin UI Specs

#### Spec 019 - Admin UI Overview
- Architecture documentation and feature overview
- Component hierarchy planning
- Route structure design

#### Spec 020 - Admin UI Architecture
**Next.js App Router Structure**

**Core Layout (`admin/src/app/`)**
- Root layout with providers (theme, auth, tenant)
- Auth layout for login/register pages
- Dashboard layout with sidebar navigation

**Route Groups**
- `(auth)/` - Unauthenticated routes (login, register, reset-password)
- `(dashboard)/` - Authenticated routes with sidebar

**API Routes (`admin/src/app/api/`)**
- 42 API route handlers
- Session management endpoints
- CMS proxy endpoints
- Admin operation endpoints

**Components (`admin/src/components/`)**
- 77 React components
- shadcn/ui integration
- Custom form components
- Content editors

#### Spec 021 - Multi-Tenant Schema
**Admin Database Schema (`admin/prisma/schema.prisma`)**

**Core Models**
- `User` - Email, password hash, OAuth, preferences
- `Session` - Active tenant/environment tracking
- `Tenant` - Name, slug, branding (JSON), settings
- `Environment` - Type (DEV/STAGING/PROD), color coding
- `TenantMember` - User-tenant relationship with role
- `EnvironmentAccess` - Per-environment role overrides

**Role Hierarchy**
- OWNER - Full tenant control
- ADMIN - Team and settings management
- EDITOR - Content creation and editing
- VIEWER - Read-only access

**Environment Types**
- DEVELOPMENT (green) - Safe for testing
- STAGING (amber) - Pre-production
- PRODUCTION (red) - Live content

#### Spec 022 - Admin Authentication
**BetterAuth Integration (`admin/src/lib/auth/`)**

**Features**
- Email/password authentication
- Google OAuth integration
- Session management (7-day expiry)
- Password requirements (12+ chars, bcrypt cost 12)

**Server Functions**
- `getServerSession()` - Get current session
- `requireAuth()` - Auth guard middleware
- `requireSuperAdmin()` - Super admin guard
- `requireRole(role)` - Role-based guard
- `getSessionContext()` - Full context with tenant/env

**Pages**
- `/login` - Email/password and OAuth login
- `/register` - New user registration
- `/forgot-password` - Password reset request
- `/reset-password` - Password reset form
- `/invite/[token]` - Accept invitation

#### Spec 023 - User Management
**Team Management**

**Models**
- `TenantMember` - Role-based membership
- `Invite` - Pending invitations (7-day expiry)
- `EnvironmentAccess` - Role overrides per environment

**Features**
- Invite users via email
- Assign roles (Owner/Admin/Editor/Viewer)
- Environment-specific role overrides
- Role permission checking
- Member removal

**Pages**
- `/settings/team` - Team member list and invites
- `/admin/users` - Super admin user management

**API Routes**
- `POST /api/tenants/[id]/members` - Add member
- `PATCH /api/tenants/[id]/members/[userId]` - Update role
- `DELETE /api/tenants/[id]/members/[userId]` - Remove member
- `POST /api/tenants/[id]/invites` - Send invite
- `GET /api/tenants/[id]/invites` - List invites

#### Spec 024 - Tenant & Environment Management
**Tenant Administration**

**Features**
- Create tenants with default environments
- Tenant settings and branding
- Environment CRUD operations
- Default environment selection
- Environment color coding

**Pages**
- `/admin/tenants` - Tenant list (super admin)
- `/admin/tenants/[id]` - Tenant details
- `/settings/environments` - Environment list
- `/settings/environments/[id]` - Environment editor

**API Routes**
- `GET /api/admin/tenants` - List all tenants
- `POST /api/admin/tenants` - Create tenant
- `PATCH /api/admin/tenants/[id]` - Update tenant
- `GET /api/tenants/[id]/environments` - List environments
- `POST /api/tenants/[id]/environments` - Create environment
- `PATCH /api/tenants/[id]/environments/[envId]` - Update
- `DELETE /api/tenants/[id]/environments/[envId]` - Delete

#### Spec 025 - Content Management UI
**Content Editors**

**Field Components (`admin/src/components/content/fields/`)**
- `ShortText` - Single line text input
- `LongText` - Multi-line textarea
- `WYSIWYG` - Tiptap rich text editor
- `Number` / `Decimal` - Numeric inputs
- `Date` / `DateTime` - Date pickers
- `Boolean` - Toggle switch
- `Dropdown` - Select with options
- `Media` - Media picker with preview
- `Reference` - Content reference picker
- `Repeater` - Repeatable field groups
- `Component` - Component picker

**Pages**
- `/content/pages` - Page type list
- `/content/pages/[pageType]/[slug]` - Page editor
- `/content/posts` - Post list
- `/content/posts/[slug]` - Post editor
- `/content/collections` - Collection list
- `/content/collections/[key]` - Collection items
- `/content/collections/[key]/[itemId]` - Item editor

**Features**
- Auto-save drafts
- Version history panel
- Preview integration
- Validation feedback
- Field length limits

#### Spec 026 - API Key Management
**API Key UI**

**Features**
- Create read/write tokens
- Display token once at creation
- Prefix display (cms_rd_ab..., cms_wr_xy...)
- Usage tracking (last used, count)
- Revocation with reason

**Models**
- Extended ApiToken with usage tracking
- Revocation metadata

**Pages**
- `/settings/api-keys` - Key list and creation

**API Routes**
- `GET /api/tenants/[id]/environments/[envId]/keys` - List keys
- `POST /api/tenants/[id]/environments/[envId]/keys` - Create key
- `DELETE /api/tenants/[id]/environments/[envId]/keys/[keyId]` - Revoke

#### Spec 027 - Audit Logging
**Audit Trail System**

**Model (`AuditLog`)**
- Timestamp, actor (user/API key/system)
- Action category (AUTH, CONTENT, MEDIA, ADMIN, API_KEY, WEBHOOK, SYSTEM)
- Outcome (SUCCESS, FAILURE, DENIED)
- Resource type and ID
- Request metadata (IP, user agent, request ID)

**Service (`audit-service.ts`)**
- Batched async writes
- Configurable retention (30-365 days)
- Query filtering by action, actor, date range

**Pages**
- `/settings/audit-log` - Filterable log list
- `/settings/audit-log/[logId]` - Detailed view

**API Routes**
- `GET /api/tenants/[id]/audit-logs` - Query logs
- `GET /api/tenants/[id]/audit-logs/[logId]` - Get detail

#### Spec 029 - Theming & Branding
**Tenant Branding**

**Customizable Elements**
- Logo URL with dimensions
- Primary color with foreground
- Accent color with foreground
- Favicon URL

**Context Provider (`BrandingProvider`)**
- Tenant-specific branding injection
- CSS variables for colors
- Dynamic logo rendering

**Theme System**
- Light / Dark / System mode
- next-themes integration
- User preference persistence

**Pages**
- `/settings/branding` - Branding editor

#### Spec 030 - Deep Linking & Collaboration
**URL-Based Navigation**

**URL Structure**
- `/t/[tenantSlug]/e/[envSlug]/content/...` - Deep links
- Bookmarkable content URLs
- Shareable links

**Link Resolution (`deep-link.ts`)**
- Tenant slug resolution
- Environment slug resolution
- Access permission checking
- Super admin bypass

**Short Links**
- `ShortLink` model for URL shortening
- `/go/[code]` - Redirect handler

**Pages**
- `/t/[tenantSlug]/e/[envSlug]/` - Deep-linked dashboard
- `/t/.../content/pages/[type]/[slug]` - Deep-linked page
- `/t/.../content/posts/[slug]` - Deep-linked post
- `/link-not-found` - Invalid link handler

#### Spec 031 - Super Admin Reporting
**Platform Analytics**

**Metrics**
- Tenant counts (total, new, active)
- Environment stats by type
- User stats (total, new, active, super admins)
- Activity metrics (API calls, content edits, logins)

**Service (`reports-service.ts`)**
- Aggregate queries
- Trend calculations
- Export formatting

**Pages**
- `/admin/dashboard` - Platform overview
- `/admin/reports/tenants` - Tenant report
- `/admin/reports/activity` - Activity trends

#### Spec 032 - Backup & Restore
**Backup System**

**Model (`Backup`)**
- Level: ENVIRONMENT, TENANT, PLATFORM
- Manifest with version, format, metadata
- Checksums for integrity
- Storage URL (internal/external)
- Auto-expiry support

**Service (`backup-service.ts`)**
- `create(level, options)` - Create backup
- `validate(backupId)` - Verify integrity
- `restore(backupId, options)` - Restore data
- Include media option
- Include audit logs option

**Pages**
- `/settings/backups` - Backup list and actions

---

### Cross-Cutting Specs

#### Spec 033 - API Documentation
**OpenAPI 3.1 Integration**
- Full API specification in OpenAPI 3.1 format
- Scalar documentation viewer at `/docs`
- JSON spec available at `/docs/json`
- SDK examples for common operations

#### Spec 034 - API Key Rotation
**Primary/Secondary Key System**

**Features**
- Generate secondary key from primary
- Grace period for migration (default 7 days)
- Promote secondary to primary
- Auto-expire secondary if not promoted
- Time-limited secondary keys

**Service (`api-key-rotation.ts`)**
- `createSecondary(keyId, gracePeriod)` - Generate secondary
- `promoteSecondary(keyId)` - Promote to primary
- `extendSecondary(keyId, days)` - Extend grace period

#### Spec 035 - Security & Access Control
**Token-Level Permissions**

**Features**
- READ tokens for public content
- WRITE tokens for mutations
- Token scope validation per endpoint
- Data isolation by tenant + environment
- Audit trail for all operations

**Middleware (`access-control.ts`)**
- Permission checking per route
- Automatic 401/403 responses

**Tests**
- Access control tests (8 tests)

#### Spec 036 - Admin UI Guidelines
**Smart Input Component (`smart-input.tsx`)**

**Input Types**
- Email → `type="email"` (mobile keyboard)
- Phone → `type="tel"` (phone keyboard)
- URL → `type="url"` (URL keyboard)
- Number → `inputMode="numeric"` (number pad)

**Features**
- Character counters
- Pattern validation with error messages
- 44px minimum touch targets

**Field Length Limits**
- Title: 255 max
- Slug: 255 max
- Short description: 500 max
- Rich text: 100,000 max

**Responsive Breakpoints**
- Mobile: < 640px
- Tablet: 768px
- Desktop: 1024px+

**Tests**
- UI guidelines compliance tests

#### Spec 037 - Integration Testing
**API Client Validation**

**Test Suite (`client-compatibility.test.ts`)**
- Response structure validation for all content types
- Pagination compatibility tests
- Authentication method tests
- Error handling tests
- Feed format validation

**Configuration**
- Data volume settings (minimal/moderate/stress/custom)
- Configurable seed data

**Test Count**
- 75+ tests validating client SDK compatibility

---

### Test Summary

**Total Tests: 726**

**API Tests**
- Integration tests: 9 files, 200+ tests
- Unit tests: 15 files, 150+ tests
- API compatibility: 75+ tests

**Admin UI Tests**
- Component tests: 14 files, 150+ tests
- Service tests: Coverage for all major features

### Changed

- **License: AGPL-3.0-only for the server, MIT for what you build on.** The root `LICENSE` is now the GNU AGPL-3.0; `api`, `admin`, `packages/shared`, the website and marketing tools declare `AGPL-3.0-only`. `packages/client`, `packages/dotnet`, `starters/`, `samples/` and `deploy/` keep MIT through their own `LICENSE` files. The OpenAPI document, website (footer, pricing, home, community, docs, llms.txt, JSON-LD), README, contributing guide and marketing kit (copy and rendered images) say so. Nothing was released under MIT before this change.

- Admin UI builds a standalone server when `NEXT_OUTPUT=standalone` (used by the Docker image); `api/Dockerfile` rewritten for the pnpm workspace (Node 22, build context = repo root)
- Admin UI logs Prisma queries only in development (`PRISMA_LOG_QUERIES=true|false` overrides)
- Redis replaced by Valkey 8 (BSD-3 licensed, Redis-protocol compatible) in all Docker Compose files; new volume `cms-valkey-data`

- N/A

### Deprecated

- N/A

### Removed

- All references to a third-party CMS product, across code, tests, API docs, specs and project docs:
  - API docs examples now call the REST API directly over HTTP
  - the compatibility report no longer reports a vendor SDK version
  - the vendor-named client test is now `verify/client-compatibility.test.ts`
- `docs/cms.md`, a copy of third-party API documentation; to be replaced by this project's own API reference

- N/A

### Fixed

- **Fixes from the showcase end-to-end suite** (`e2e/showcase`, `pnpm test:showcase-e2e[:twice]`):
  - **Images:** Astro's `LOOMWORK_IMAGES_UNOPTIMIZED` for media the server can't reach.
  - **Sample content:**
    - Wayfarer's `/shop` is no longer retired with a 410.
    - Ember & Oak's and Relay's broken links are fixed, and Ember & Oak's wholesale price list is now a generated PDF.
    - Pack tests refuse shadowed shop paths and links to unpublished posts or missing files.
  - **Starters:**
    - no footer links to catalog collections when a site has a shop;
    - ASP.NET feeds and sitemaps answer HEAD;
    - "More demos" leaves out the current site by `LOOMWORK_SITE_ID` or site name;
    - DJ gig pages get "Get tickets", "Add to calendar" and Event JSON-LD;
    - the Volta spin slider works from the keyboard with motion on;
    - no Back button on single-step forms;
    - no `[NUXT_E5002]` errors (Nuxt app manifest off).
  - **Website:** the form events route exists, and links to loomwork.link in Markdown use https.
  - **Admin UI:**
    - a session without an active environment gets a sensible default;
    - the demo visitor is refused API keys, webhooks, backups, commerce, environments and invites by address, not only in the sidebar.
  - **Visitor details on form entries:** entries record the visitor's browser (`X-Loomwork-Visitor-User-Agent`, honoured only with a key). The Nuxt, SvelteKit and ASP.NET starters now also forward the visitor's IP, so visitors no longer share one rate limit.
- **License audit and AND expressions**: SPDX expressions such as `Apache-2.0 AND MIT` are now parsed properly (every part must be allowed; OR needs one), so `posthog-js` passes without being hidden as a dev dependency
- **Rate limiting answered 500**: the limiter's error had no `statusCode`, so every rate-limited request returned 500 INTERNAL_ERROR; it now throws `ApiError.rateLimited` (429 RATE_LIMITED), covered by a test
- **ASP.NET Core starter smoke test without a demo API**: `Redirects_from_the_cms_are_applied` called the API before the skip check and failed in CI; the API helper now skips like the other smoke tests
- The API reference at `/docs` rendered blank in production: the strict Content Security Policy blocked Scalar's inline script. `/docs` now has its own policy (inline script and styles from the same origin only; the API keeps the strict one), uses bundled fonts and has Scalar's hosted "Ask AI" agent turned off, so the page makes no third-party requests
- Sample "about" page (Ember & Oak): a focus keyword that matches its own copy
- Both clients list the content model (`schema.pageTypes()`/`collections()`, `Schema.PageTypesAsync()`/`CollectionsAsync()`, read key) and media (`Media.ListAsync` in .NET)
- A redirect lookup miss (`/v2/seo/redirects/?path=`) says which path had no match; a page whose type is `FAQPage` gets its FAQ questions in that node instead of a second `FAQPage` node
- Reference expansion follows the schema into `component_picker` sections, components and repeaters, and expands collection references (`{ meta: { id, collection, locale }, ...fields }`) as well as page references (now with `page_type` and `title`), in page reads and collection lists. `levels` counts reference hops (cycle-safe). Collections default to `levels=2`, so their references now arrive expanded; all five starters accept both forms
- RSS/Atom/feed sitemap use the site settings (name, base URL, posts `url_pattern`) and write valid XML (`isPermaLink="true"`, was a bare attribute); the legacy `blog_*` settings still apply
- `@loomwork-cms/client`: `headTags` uses the API's ready-made `meta_tags`/`link_tags` (so `article:*` and `twitter:image:alt` are rendered); `SeoBlock` gains `url`, `answer`, tag lists and `article`; collection item `seo` lives in `meta` as the API returns it; new `media.list()`
- Single author, category and tag reads return `{ data: … }` like every other delivery route (they returned the bare object, so the clients' `get` returned nothing)
- Collection item lists report the real total in `meta.count` (it was the page size plus one)
- hreflang alternates include every locale the site declares (`site.locales`), so translations get `hreflang` links
- Page responses (single, list, search) include the version `title`
- Clients send the key in the `Authorization: Bearer` header instead of `?auth_token=`; `twitter:image:alt` rendered; author social field names match the API
- Admin UI repeater editor: shows the repeater's sub-fields (it never read them) and saves rows as plain objects (it wrapped them as `{ id, fields }`, corrupting content); old wrapped rows are still read
- Admin UI dropdown fields accept options stored as plain strings
- SEO description fallback uses prose only, skipping links, icon names, button labels and alt text
- Import prepares storage before uploading media; on a fresh install the storage container didn't exist yet and media imports failed
- Site settings in packages: unknown keys are dropped with a warning instead of failing the whole import; `locales` is now a site setting
- Import remaps collection item references nested in components, component pickers and repeaters (not just top-level fields), following `schema.components`
- OpenAPI document titled "Loomwork API" with project contact; media upload docs no longer name a single storage provider
- Webhooks now fire on content changes: every page, post and collection item create, update (published, draft, unpublished) and delete queues deliveries to subscribed, active webhooks. Before, only test deliveries were ever sent. A webhook failure never fails the content write.
- Post editor and the create-page/create-post dialogs crashed in the browser: "none" dropdown options used an empty value, which Radix Select rejects (found by the new end-to-end tests)
- Pages: status is stored as the database enum (`PUBLISHED`/`DRAFT`) and returned lowercase; creating, updating and listing pages failed against a real database
- Page search used non-existent table names and never worked; rewritten with bound parameters
- Post search no longer errors on input such as `C++` or `don't` (`websearch_to_tsquery`)
- Bulk operations store a real database NULL for empty parameters
- API docs default to the JavaScript client sample
- API: 0 TypeScript errors (from 219)

- One key format everywhere (`cms_(read|write)_` + 32 hex, as the API requires); Admin UI keys previously used formats the API rejected
- Admin UI production build (unused imports); 0 type errors in the Admin UI
- API: 212 TypeScript errors fixed without behaviour change (typed route generics, optional-property handling)

#### Local setup and Media page (December 2026)
- `admin:create` script: construct PrismaClient with the `pg` adapter (required by Prisma 7), load `.env.local`/`.env`, and send an `Origin` header so BetterAuth accepts the signup
- API migrations: added `20261216000000_sync_schema_drift`, bringing the database in line with `schema.prisma` (workflow, scheduling, preview, bulk-operation tables and later columns were missing from the initial migration)
- CMS proxy (`/api/cms/[...path]`): forwards the request's own content type and raw body bytes, so multipart uploads arrive intact
- Trailing slashes: `skipTrailingSlashRedirect` is now on, and `middleware.ts` reproduces the `/foo/` → `/foo` redirect for everything except `/api/cms/`, so proxied requests keep the slash the CMS API requires
- Media page: calls the CMS API through the `/api/cms` proxy, so requests carry the active environment's API key, instead of calling the API directly with no credentials
- Pages list: with no page type selected, requests `/pages/*/` (single pages) instead of the nonexistent `/pages/`
- Collections in the Admin UI:
  - client uses `/v2/admin/collections/` and exposes `schema.fields` as `fields`
  - `getCollection` resolves a collection by key
  - collection item lists are unwrapped from the keyed collection shape
  - `getCollectionItem` pages through the list, since the API has no single-item read route
- Admin collection routes now return `schema` contents; the response schema had been stripping them to `{}`
- Seed: FAQ collection fields now have keys and valid types (`short_text`, `wysiwyg`), and re-seeding refreshes them
- Rich text field: Tiptap `immediatelyRender: false`, fixing the SSR crash on collection item pages
- Page types in the Admin UI:
  - client uses `/v2/admin/page-types/`, exposing `schema.fields` as `fields`
  - admin page-type routes now return `schema` contents
  - seeded Landing Page fields now have keys and valid types
- Pages list "All types" merges single pages (`*`) with every page type, newest first, and paginates the result in the client
- `/settings` (the header's Settings link) redirects to `/settings/environments` instead of returning 404
- Webhooks page: calls the CMS API through the `/api/cms` proxy, instead of calling the API directly with no credentials
- CMS proxy:
  - sends the write key for `/admin/` routes, including reads, since they hold settings such as webhook secrets
  - passes 204/205/304 responses through without a body; deletes had been returning 500

- N/A

### Security

- API request logs redact `auth_token` values
- Draft preview (`preview=1`) now requires a write key; read keys get 403. Before, any read key could read unpublished drafts. The Admin UI's CMS proxy uses the write key for previews.
- Provisioning now re-registers an environment's existing keys with the API, so `provision:backfill` repairs an API database that was reset or restored
- Bulk operations now check every item belongs to the caller's organization; before, any write key could publish or delete another organization's content by id
- Page search no longer interpolates the page type into SQL (SQL injection)
- The Admin UI's CMS proxy no longer uses hard-coded shared demo tokens, and reads the active environment from the current session rather than the user's latest one
- Admin UI no longer logs newly created plaintext API keys

- N/A
