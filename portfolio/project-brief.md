# Loomwork: project brief

Measured 19 December 2026 on `main`, after the largest release since launch was merged, published and deployed:
eleven features (specifications 051 and 066 to 076). Section 11 lists what changed since the 18 December brief;
"Update, 19 December" there is the part to write about.

## 1. Summary

- **Name:** Loomwork (repository folder: `cms`)
- **What it is:** a self-hosted, open-source headless content management system. Teams model their content
  (pages, blog posts, collections, forms, products), edit it in a web admin, and deliver it through a REST API
  to any website or app. It is built for developers and agencies who run sites for several clients, each with
  its own development, staging and production environments.
- **Version:** 0.1.0 (API, Admin UI, client libraries); no tagged releases yet
- **Status:** open source and live. The server is AGPL-3.0 with a commercial license available; the client
  libraries, starter kits and samples are MIT. The website and seven demo sites run on Railway. The packages were
  published on 18 December 2026 at version 0.1.0: five on npm (`@loomwork-cms/client`, `/forms`, `/mcp`, `/cli`
  and `create-loomwork-site`) and `Loomwork.Client` on NuGet. A new site starts with `npx create-loomwork-site`.
- **Tagline:** "Weave your content. Ship it anywhere."
- **Links:**
  - Website: https://www.loomwork.link (itself built on Loomwork; `loomwork.link` redirects there)
  - Source: https://github.com/sirforce/loomwork
  - Admin UI: https://cms.loomwork.link (a read-only demo login is offered on the website)
  - API: https://api.loomwork.link (reference at https://api.loomwork.link/docs)
  - Seven demo sites, each a fictional business on a different starter:

    | Demo | Business | Framework |
    |---|---|---|
    | https://coffee.loomwork.link | Ember & Oak, a coffee roaster with a shop | Next.js |
    | https://travel.loomwork.link | Wayfarer Journal, a travel magazine | Astro |
    | https://restaurant.loomwork.link | Harbor Table, a restaurant with catering forms | Nuxt |
    | https://saas.loomwork.link | Relay, a SaaS product | SvelteKit |
    | https://agency.loomwork.link | Northlight Studio, a design agency | ASP.NET Core |
    | https://dj.loomwork.link | Halcyon Hart, an event DJ with bookings and vouchers | SvelteKit |
    | https://launch.loomwork.link | Volta One, an electric bike launch | Astro |

## 2. Why it exists

Hosted headless CMS services charge per seat and per environment, and keep the content on their servers.
Loomwork gives the same workflow (structured content, an editing UI, an API for any front end) as software you
run yourself. It adds multi-client and multi-environment management for agencies, and makes search and sharing
metadata (SEO, Open Graph, schema.org, answers for AI search) part of the content model rather than an
afterthought. Since the last brief it has grown the things a small business site usually bolts on from other
services: forms with a processing pipeline, a product catalog with cart and hosted checkout, theming, banners and
an audit trail.

## 3. Features and capabilities

**Model and manage content**
- Pages with typed schemas (page types), including components, section pickers and repeaters
- Collections: simpler typed lists such as FAQs, products or locations; collections can have repeaters
- Blog posts with authors, categories and tags, previous/next navigation and share bars on the starters
- A rich text editor (Tiptap) and fields for text, numbers, dates, dropdowns, media and references
- Content in several locales, with fallback to the default locale
- A media library on Azure Blob or any S3-compatible storage (Cloudflare R2 in production). Media carries
  credit, licence and caption metadata, read from uploaded files where present, which feeds schema.org
  ImageObject/VideoObject and image and video sitemaps (spec 063)

**Forms (spec 053)**
- A drag-and-drop form builder: 21 input types, steps, conditional logic, calculated fields and endings that
  change with the answers; undo and keyboard shortcuts
- A processing pipeline per form, designed visually: branch, tag, score, assign with a deadline, notify, review
  with approve and reject exits
- An inbox of entries with status, disposition, notes and assignment; reports; CSV export
- Rendered on every starter by a shared MIT engine (`@loomwork-cms/forms`, with a C# port for ASP.NET Core);
  spam checks with Cloudflare Turnstile and per-visitor rate limits

**Sell (spec 057)**
- A product catalog as content: variants with SKU, price and stock
- Cart on the starters, checkout on the payment provider's hosted page (Stripe, PayPal, Amazon Pay, Shopify;
  provider webhooks are signature-verified), and orders in the Admin UI
- Provider credentials are write-only and encrypted; a test-only switch refuses live payments
- On the live demos no payment provider is connected yet, so the cart stops at a "checkout not available"
  notice

**Look and announce (specs 060-062)**
- Site themes: palettes for light and dark, 16 self-hosted open-source fonts, radius and layout choices, with a
  live preview and a contrast check that fixes pairs below WCAG AA with one click
- Notification banners, site-wide or per page: tone, start and end times with a time zone, dismissible and
  collapsible
- Social profile links in the footer, share bars with plain links (no social-network scripts), Open Graph and X
  cards on every page and post

**Search, sharing and AI answers (spec 039)**
- An SEO tab on every item: title, description, focus keyword, canonical, noindex/nofollow, share image,
  previews and a checklist; site-wide SEO settings, redirects (wildcards, 410 Gone) and an SEO audit
- Every API response carries a ready-to-render `seo` block: meta and link tags, Open Graph, hreflang and
  schema.org JSON-LD
- Answer summaries for AI search, `llms.txt`, robots.txt, sitemaps and RSS

**Deliver content**
- REST API under `/v2/` with read and write keys per environment; drafts need a write key
- Pagination, draft preview and reference expansion; signed webhooks with delivery history; background jobs
  (BullMQ on Valkey/Redis)
- Interactive API reference (OpenAPI 3.1, Scalar) at `/docs`
- Client libraries: `@loomwork-cms/client` (TypeScript) and `Loomwork.Client` (.NET 8 and 11)

**Build with it, including with AI agents (specs 054-055)**
- Five starter kits (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core), each with SEO head tags, sitemaps,
  redirects, preview mode, webhook cache refresh, themes, forms, cart and pluggable cookieless analytics
- `create-loomwork-site` scaffolds a site from any starter and sample; `loomwork codegen` generates TypeScript
  or C# types from the content model
- `@loomwork-cms/mcp`: an MCP server so AI coding agents can read the content model and create drafts (publishing
  needs explicit confirmation; no tool reaches keys, users or tenants); `AGENTS.md` files throughout
- A dev container for GitHub Codespaces and Railway config for each starter

**Administer clients and teams (Admin UI)**
- Tenants with development, staging and production environments, fully isolated in the API
- Users with roles per environment (Owner, Admin, Editor, Viewer); invitations; email and password or Google
  sign-in; password reset and email verification
- API keys with rotation, tenant branding, light and dark themes, a dashboard and a super-admin area
- An audit log of every change and security event in both the Admin UI and the API, one timeline per tenant.
  It records field names, never values. Retention is per tenant, forever by default (spec 056)
- A read-only demo visitor account that sees masked data and can't open restricted pages by URL
- Sign-up is by invitation unless the operator opens it; switching tenant keeps you in the same kind of
  environment (Production stays Production)

**Security built in**
- Every tenant and environment is isolated in the API, including version history and scheduling
- Rate limits are shared between API replicas (Redis), per caller, per visitor and per key; only the site
  servers may tell the API a visitor's address
- CMS HTML is sanitised wherever it is rendered or syndicated (sites and feeds); uploads are checked against
  their real content, and anything that is not an image, video or audio file is served as a download
- Outgoing requests (webhooks, media from a URL) can't reach private networks; webhooks can be limited to named
  hosts
- The audit log names a person only when the Admin UI has signed the request; the API and Admin UI refuse to
  start in production with default secrets
- Security headers and a Content-Security-Policy on the Admin UI and every starter

**Back up and move content**
- One package format for full backups, selective exports and single items, importable anywhere (merge, skip or
  replace, with a dry run); nightly backups to a private bucket; a sample-content gallery with a dry run
- **Backups that can be trusted:** every backup has checksums per section and per media file, and can be verified
  before anything is changed; a damaged backup is refused, or restored without its damaged parts on request
- **Complete backups:** version history, schedules, settings and integrations as well as content. Orders, form
  submissions and secrets are only ever written encrypted, with a password that is never stored; nightly backups
  can include them too, encrypted so that only that password opens them
- **Careful restore:** a preview first, the environment's name typed to confirm, and an automatic safety backup
  kept seven days so a mistaken restore can be reversed
- **Restore single items:** browse a backup by kind, search it, see which items differ from what is live, pick
  any number and restore just those. Built for large sites: searched and paged on the server
- **Into another environment, nothing crosses by accident:** webhooks arrive switched off, payment keys and
  personal data stay behind unless chosen one at a time, orders come only as marked copies that nothing can act
  on, and a webhook is not switched on while another environment still calls the same address
- A payment provider cannot be switched on until it is confirmed to know that environment's webhook address

**Not usable yet**
- Version history and scheduling exist in the API but have no Admin UI yet. Approval workflows, preview links
  and bulk operations are written but switched off until spec 051 gives them identities.

### Added on 19 December (specs 051, 066 to 076; all live)

- **Working with other people**
  - *Who did what:* the Admin UI signs the name and role of the person behind each API call, so review
    workflows, bulk operations and preview links know who is acting (and so does the audit log).
  - *Review notes on drafts:* questions, bugs and suggestions pinned to a field, with replies, mentions by email
    and resolve; open bugs are counted in the content lists.
  - *Editing together:* a save never overwrites a newer one in silence. It is refused with who saved and when,
    and the editor shows the differences ("keep mine" or "use theirs"). Editors see who else has an item open;
    the first holds a soft edit lock that others can take over.
- **Forms that run a process**
  - *Variables and step outputs:* a pipeline step can use answers, earlier steps' results and formulas.
  - *Review steps:* a submission can wait for one or several people to approve, reject or send back, from the
    Admin UI or from a link in an email.
  - *Hooks:* your own code or an HTTP endpoint can check or change content and submissions before they are saved
    (37 events, signed requests).
- **Signing in**
  - Two-factor sign-in with an authenticator app and recovery codes (required for super admins, optional per
    tenant), sign-in links by email, and an optional captcha.
- **Content and search engines**
  - *Generated share cards:* a published item with no image of its own gets a 1200 x 630 card drawn from its
    title and the site's theme, in Latin, Arabic, Hebrew and emoji.
  - *Variables in SEO text:* titles and descriptions built from an item's fields and the site's name.
  - *Members-only content:* pages, posts and collection items can be restricted to site visitors who hold a tag.
    The site signs a short token for its visitor; the API hides restricted items everywhere else, including
    search, sitemaps and references from public pages.
  - *Versioned documentation:* workspaces with versions and a tree of pages; a new version starts as a copy;
    `latest` is an alias; older versions point search engines at the latest.
- **Moving in**
  - *Import from a blog export file:* upload the XML a blog's export tool writes, read a report of what would
    happen, then start. Posts, pages, authors, categories, tags, images and a redirect from every old address.

### Built on 19 December, not yet live (spec 078)

**Copy and sync between environments.** Built, tested and reviewed on a branch; not merged, not in the public
repository, not on production. Say "built, coming next", not "live".

- **Copy to…** in the page, post and collection item editors: what is saved goes to another environment of the
  tenant, with the files it shows and anything it refers to that the other environment lacks. An Editor can do
  it; an Editor's copy always arrives as a draft.
- **Compare and sync** (Admins): choose two environments and see, thing by thing, what is only in one, what
  changed where since the last sync, and what changed on both sides, with the names of the fields that differ.
  Tick what to bring and what to remove, preview, then run. "Replace all" makes the target a mirror.
- **Into Production content arrives as drafts by default:** what is live stays live until someone publishes.
- **The preview** lists every price that changes, new product variants, and products that have orders.
- **What never moves:** orders, form submissions, analytics, audit entries, API keys, members, secrets and the
  site address. Stock in the target is never changed.
- **Safety:** a backup of the target first; nothing is removed unless ticked; removed content goes to the
  trash; a product someone has paid for and not received is not removed; things changed on both sides need a
  choice for each; into Production the environment's name is typed.
- **API first:** five calls with each environment's own key do everything the screen does.

## 4. Numbers

| | |
|---|---|
| Code | About 356,000 lines in 2,334 files: TypeScript 283,145, JavaScript 22,876, CSS 21,941, C# 15,607, Astro 4,187, Vue 2,353, Svelte 2,329, SQL 2,144, Shell 708, Razor 504 |
| Of which tests | 105,984 lines |
| Tests run | **8,981 passed, 0 failed**, 19 Dec 2026, across 15 suites: Admin UI 3,048, API 1,959, API against a real database 1,286, Nuxt 629, SvelteKit 626, Next.js 424, Astro 332, website 191, forms 183, MCP 85, scripts 67, create-loomwork-site 62, client 47, .NET client 27, CLI 15. (The four starters and the .NET client were run earlier the same day and their code has not changed since; the rest were run again for this brief, on the 078 branch.) |
| Fresh-install proofs | 14 scripts that start the whole product from nothing in Docker and exercise it through its public surface: **639 checks, all passing**, 19 Dec (the new one syncs Development to Staging to Production and back, with stock and a paid order in play: 55 checks) |
| Browser tests (Admin UI) | 20 Playwright tests, including one with two people in two browsers, 19 Dec |
| End-to-end (showcase) | 9,720 browser checks per showcase run (all eight sites and the Admin UI); last run 17 Dec, no failures |
| Dependency audit | 0 critical and 0 high advisories in production dependencies (18 Dec); the licence audit admits only permissive licences, with 24 reviewed exceptions (19 Dec) |
| Live Lighthouse | Measured 17 Dec, not repeated since: accessibility, best practices and SEO 100 on all eight sites; desktop performance 99-100; mobile performance 87-100 |
| Commits | 695 (11 of them on the 078 branch), first commit 30 Jan 2026 |
| Specifications | 63 implemented (the 63rd, copy and sync, on its branch), 7 open, 1 on hold before being written (interface dictionaries) |
| Releases | None tagged (0.1.0) |
| Documentation | 297 files, 55,013 lines (specs, developer guide, READMEs, runbooks, launch kit) |

Lines are physical lines in git-tracked files by extension, with dependency and build folders left out; the
test counts are from actual runs on 19 December 2026, not a count of test functions.

Live Lighthouse per site (17 Dec 2026, mobile / desktop performance; the other three categories are 100):
www 87/100, coffee 99/100, travel 99/100, restaurant 92/99, saas 93/100, agency 100/100, dj 96/100, launch 94/100.

## 5. Types of code

- **TypeScript (API):** the content API, workers, storage drivers, SEO engine, forms, commerce, audit, export and
  import, MCP server, tests
- **TypeScript/React (Admin UI):** the Next.js admin, its form and pipeline designers, server routes and tests
- **TypeScript, Vue, Svelte, Astro, JavaScript (starters and website):** the Next.js, Nuxt, SvelteKit and Astro
  starters, and the marketing website (Astro, rendered from Loomwork content)
- **C# and Razor:** the .NET client library, the ASP.NET Core starter and its C# port of the form engine
- **SQL:** database migrations
- **Shell:** the showcase, demo and deployment scripts, and the public-repo publish script
- **CSS:** brand tokens, themes and site styles

## 6. Architecture

```
  Websites / apps ──REST (read key)──▶  Loomwork API (Fastify) ──▶ PostgreSQL (content DB)
  (starters, clients, MCP agents)            │   ▲                 one organization per environment
                                   jobs ▼    │   │ webhooks out, payment-provider webhooks in
                                  Valkey/Redis (BullMQ) ──▶ Worker (writes, webhooks, forms
                                             │                pipeline, scheduled jobs, backups)
                                  Object storage: Azure Blob / Azurite, or S3-compatible (R2)

  Editors ──browser──▶ Admin UI (Next.js) ──▶ PostgreSQL (admin DB: users, tenants, keys, audit)
                            └── /api proxies ──(the environment's own key)──▶ API
```

- **API:** Node.js, TypeScript, Fastify, Prisma, PostgreSQL, BullMQ, Zod
- **Admin UI:** Next.js 16, React, shadcn/ui and Tailwind CSS, BetterAuth, Prisma, Resend for email
- **Production (since 17 Dec 2026):** Railway runs Postgres, Redis, the API, worker, Admin UI, website and seven
  demo sites, built from the public repository. The demos and the Admin UI sleep when idle. Cloudflare provides
  DNS, R2 storage for media (public at media.loomwork.link) and private backups, and Turnstile for forms.
- **What leaves the server:** webhook calls to URLs the user sets, email through Resend, media to storage,
  form spam checks to Turnstile, checkout hand-off to the chosen payment provider, Google sign-in if enabled,
  and cookieless analytics events to PostHog from the public sites. Audit records hold no content or secrets.

## 7. How it was built

Basis: `portfolio/process-learnings.md`, written while the showcase was reviewed and launched.

- **Planned first.** Numbered specifications are written before code and moved to `specs/implemented/` when
  done; 50 are implemented. Since the last brief, specs 053 and 056-063 (forms, audit, commerce, showcase
  operations, two new demos, themes, banners, social, media metadata) and parts of 052, 054 and 055 were built.
- **Test-driven,** with a failing test before each change. Database tests only touch databases whose names end
  in `_test`, a guard added after an early test run wiped a development database.
- **Built with Claude Code as the main implementer, with Brent directing and reviewing.** Claude ran parallel
  agents in separate git worktrees (one per feature or pair of starters, plus samples, website, marketing and
  deployment), merged their work and fixed what their reports found in the API, test-first. The marketing videos
  were recorded by an agent driving the Admin UI with Playwright scripts that restore every change they make.
- **A verification loop around the whole product,** not just units:
  1. Build locally in the same shape as production: `pnpm showcase:local` runs the API, worker, Admin UI,
     databases, storage and all eight sites, each provisioned as its own tenant from a sample package. Nothing
     went to the cloud until Brent had reviewed it locally.
  2. Check it from outside, the way a visitor would: a Playwright end-to-end suite (about 9,700 checks), a
     responsive audit (8 sites × 31 phone, tablet and desktop setups) and Lighthouse.
  3. Run twice and compare: a defect seen in both runs is real; one seen once is a flake to investigate.
  4. Fix at the cause with a test, then run the outside checks again.
  5. Preview remotely through HTTPS tunnels on real devices before deploying.
- **What the loop caught that unit tests did not:** container-only image failures; sample content linking to
  missing or future pages; three starters sharing one rate limit for all visitors; a read-only account opening
  restricted pages by URL; and, only over HTTPS, an Admin sign-in loop caused by the `__Secure-` cookie prefix.
  The first full runs found 16 defects that reproduced every time; the responsive audit went from thousands of
  issues per site (about 16,700 on the travel demo) to none.
- **Deployment** went from local review to eight live sites on Railway in one day. It surfaced three more
  problems: a release image missing a shared package, build-cache syntax the builder rejected, and a page cache
  the Next.js image couldn't write. All three are fixed in the repository.
- **Recording the videos found bugs too:** driving the Admin UI end to end showed the post-creation and draft
  bugs listed in section 12, which no test covered; they are being fixed test-first.
- **Open-source hygiene:** a dependency licence audit admits only permissive licences, so the MIT packages and
  the commercial license stay possible. Contributors sign a CLA. The public repository is published as clean
  commits from the private development repository.

- **A second and third pair of eyes, the day after launch.** Two independent reviews by separate AI agents
  went over the live product as an outside security researcher, a senior engineer weighing adoption, and an
  agency manager would. They found real problems: an old registration route left open on the API, version
  history and scheduling that ignored the tenant, an Admin proxy that could be steered past its role check, and
  out-of-date dependencies with known advisories. Every finding from both reviews was fixed, tested and deployed
  within a day, and the dependency audit went from 10 critical and 137 high advisories to none.
- **What that day taught:**
  - *Check behind the real proxies.* Twice a change passed every test and still misbehaved on the hosting
    platform, where requests arrive through two proxies: a framework upgrade silently stopped trusting the
    proxy hop count, and two starters took the platform's gateway for the visitor. Both were found by looking
    at what production actually recorded, and are now part of the release checks.
  - *Compare old and new side by side.* For the framework upgrade under the API, the old and new images ran
    against the same database copy and 57 requests were compared. That caught two regressions the 1,400 tests
    had not: deletes from the Admin UI would all have failed, and one masking rule was skipped.
  - *Build the image, then start it.* A dependency that exists on a developer's machine can be missing from the
    container. Every image is now built and started before a deploy.
  - *A security fix can break the product.* A new cross-origin guard refused the Admin UI's own saves behind
    the proxy, and a tightened image policy hid the media library. Each was reported by using the live product
    and fixed within the hour.
  - *Walk a stranger's first ten minutes before you publish.* With more than six thousand tests passing, a
    rehearsal of the new-user path (packages published to a private registry, every starter kit scaffolded into
    an empty folder and installed with three package managers, a fresh clone started with the one command in the
    quick start) found eleven defects none of those tests could see. `npm install` failed in every JavaScript
    kit; a new project's own tests failed; the first command in the quick start did not start the product; the
    package name belonged to someone else. All fixed the same day, before anything was published. The full
    account, with a table of what was found and why it had been invisible, is the last section of
    `portfolio/process-learnings.md`.
  - *A slow test is a finding.* The Admin UI rebuilt every page a moment after it loaded, losing anything typed
    in that moment and loading everything twice. The browser tests found it; after the fix the same suite ran
    in about 8 seconds instead of 2 minutes 24.
  - *When two places hold the same list, one is wrong.* The payment setup page listed three events to subscribe
    to and the server needed five. The page now shows the server's own list and a test compares them.
  - *Verify the path, not the description of the path.* A deploy broke one Admin page for about twenty minutes
    because the notes said database changes were applied automatically and they were not. They are now, proven
    by a deploy that showed it.
  - *Ask where settings went, not only whether they were saved.* A report that one environment showed
    another's payment keys turned out to be the tenant switcher landing in Development. The audit log showed
    exactly which saves went where.

## 8. Changelog

No tagged releases yet; everything is under **Unreleased** in `CHANGELOG.md`. Since the last brief:

- **Spec 063, media metadata:** credit, licence and caption fields; ImageObject/VideoObject JSON-LD; image and
  video sitemaps; metadata read from uploaded files
- **Spec 062, social links and sharing:** footer profile links and share bars without third-party scripts
- **Spec 061, notification banners:** scheduled, scoped, dismissible and collapsible banners
- **Spec 060, site themes:** per-site palettes, fonts and layout, with a contrast guard and a live preview
- **Spec 059, two new demos:** Halcyon Hart (event DJ) and Volta One (product launch), with code-rendered media
- **Spec 058, showcase operations:** one-command provisioning, the read-only demo visitor, retention jobs,
  nightly backups and the Railway runbook
- **Spec 057, commerce:** catalog, cart, hosted checkout, orders and provider webhooks
- **Spec 056, audit logging:** both stores, one timeline, per-tenant retention
- **Spec 053, form builder:** builder, pipeline designer, inbox and reports
- **Specs 052, 054, 055 (in progress):** the website on Loomwork, licensing documents, MCP server, CLI codegen,
  site scaffolding, dev container
- **Also:** a responsive pass across all sites, Lighthouse fixes, a no-JavaScript menu fallback, gallery and blog
  lightboxes, and fixes found by the end-to-end runs and the first deployment

Before that, the changelog records specs 001-050: the API, Admin UI, cross-cutting quality work, SEO, storage,
environment isolation and backup.

## 9. What's planned

From `specs/038`, `051`, `052`, `054` and `055`, checked against the code:

1. **Identities for workflow, scheduling, preview links and bulk operations** (spec 051), then their Admin UI
   screens and version history in the UI
2. **Schema editing in the Admin UI** (today schemas come from the API and sample packages)
3. **Finish the launch** (spec 052): publishing the npm and NuGet packages
4. **The rest of 054 and 055:** more agent tooling and the conversion site
5. **Security follow-ups:** a scheduled job for expiring API keys, two-factor sign-in, and a breached-password
   check (documented as planned)

0. **Copy and sync between environments** (spec 078) is built and waits for Brent's word to merge and deploy.

The Admin post editor fixes listed here in the last brief have shipped (see section 11).

## 10. Media

**Copy and sync (new, 19 Dec 2026)** in `marketing/screenshots/078/`, captured by the browser test on a fresh
test install with made-up data (1280 wide). The feature is not live: caption them as "built, coming next".
Some rows in `13-sync-compare.png` are leftovers of other tests with generated suffixes; crop to the top rows
or use the others.

| File | Shows |
|---|---|
| `13-copy-to-environment.png` | "Copy to…" in a page editor: the target, that the page is not there yet, and what would come along |
| `13-sync-compare.png` | Settings → Copy and sync: Development compared with Production, each thing with its state and a tick box |
| `13-sync-preview.png` | How content arrives (drafts or as it is), Replace all, and the start of the preview |
| `13-sync-confirm.png` | The confirmation: the target's name has to be typed before a sync into Production |
| `13-sync-done.png` | The result: what was added, that a backup was made first |

**Videos (new, recorded 17 Dec 2026)** in `marketing/videos/`, each folder with `<topic>-16x9.mp4`
(1920×1080), `-1x1.mp4`, `-9x16.mp4`, `poster.jpg` and `captions.srt`. Silent, with burned-in captions, each
under 7 MB. Recorded from the local showcase with sample (fictional) data by `pnpm marketing:videos`; host names
shown are the production names.

| Folder | Length | Shows |
|---|---|---|
| `08-overview-reel/` | 1:32 | **Use this one on the page.** 16 moments from the other seven: one CMS behind seven different sites |
| `01-edit-page/` | 0:45 | Edit a landing page, the SEO preview, Save, and the Next.js site updates by webhook |
| `02-blogging/` | 1:06 | Rich-text editing, featured image and alt text; on the site the share bar, previous/next and lightbox |
| `03-forms/` | 1:27 | Building a catering form, its pipeline, a real submission and the entry in the inbox |
| `04-shopping/` | 1:05 | Product variants and stock, commerce settings, the cart on the site |
| `05-site-settings/` | 1:18 | Theme presets with a contrast fix, a scheduled banner, social links |
| `06-media/` | 0:41 | Upload and asset details, then a gallery and lightbox on the Astro site |
| `07-trust-operations/` | 0:56 | Audit entry (field names, never values), roles, backups, the read-only demo visitor |

`marketing/videos/README.md` has a fuller description of each and draft post copy.

**Screenshots** in `portfolio/media/` (1440 × 900 JPEG; a `-dark` copy where listed), all recaptured on 17 Dec 2026
by `portfolio/capture.mjs` from a local stack running the current code. Data is fictional sample data: Ember & Oak
(Development) for content, commerce and settings, Harbor Table (Staging) for forms; entries, orders (test mode),
team members and the audit entry's editor are invented names on `example.com` addresses.

| File | Shows |
|---|---|
| `admin-dashboard.jpg`, `-dark` | Content counts and recent activity |
| `admin-pages.jpg`, `-dark` | Pages with type, status and filters |
| `admin-page-editor.jpg`, `-dark` | Typed fields and the hero image on a landing page |
| `admin-page-seo.jpg`, `-dark` | The SEO tab: search preview, focus keyword and checklist |
| `admin-post-editor.jpg` | A blog post in the rich-text editor, with author and category |
| `admin-collections.jpg` | Collections with item counts |
| `admin-media.jpg`, `-dark` | The media library grid |
| `admin-media-credits.jpg`, `-dark` | Asset details with credit line, creator and licence fields |
| `admin-products.jpg` | The products catalog (a collection) |
| `admin-product-variants.jpg`, `-dark` | A product variant: SKU, options, price in minor units, stock |
| `admin-orders.jpg`, `-dark` | Orders with payment and fulfilment status, test-mode badges, filters |
| `admin-order.jpg` | One order: lines, totals, customer, fulfilment and timeline |
| `admin-commerce-settings.jpg` | Payment provider settings (Stripe, not connected; write-only credentials) |
| `admin-theme.jpg`, `-dark` | Theme presets with the live site preview |
| `admin-banners.jpg`, `-dark` | A scheduled site banner with its live preview |
| `admin-social.jpg` | Social profiles with footer and share-bar preview |
| `admin-seo-settings.jpg`, `admin-redirects.jpg` | Site SEO settings and redirects |
| `admin-environments.jpg` | Development, staging and production |
| `admin-team.jpg`, `-dark` | Team members with per-environment roles |
| `admin-audit-log.jpg`, `-dark` | Audit log filtered to one editor, an entry open showing field names only |
| `admin-backups.jpg`, `-dark` | A labelled backup and the nightly backups list with restore |
| `admin-samples.jpg`, `-dark` | The sample-content gallery |
| `admin-forms.jpg` | Forms list with response counts |
| `admin-form-builder.jpg`, `-dark` | The catering form in the step-by-step builder |
| `admin-form-pipeline.jpg`, `-dark` | Its pipeline: branch on party size, tag, assign, round robin |
| `admin-form-entries.jpg`, `-dark` | The entries inbox with status, disposition and assignee |
| `admin-form-entry.jpg` | One entry: answers, workflow, tags and pipeline |
| `admin-form-reports.jpg`, `-dark` | Form report: totals, submissions over time, funnel, by status |
| `api-docs.jpg` | The API reference at `/docs` |
| `website-home.jpg`, `website-guide.jpg` | The website and developer guide (local build) |
| `mark-light.svg`, `mark-dark.svg`, `app-icon.svg` | The Loomwork mark and app icon |

Also: per-starter screenshots in `starters/*/screenshots/`, demo screenshots and a Volta scroll-through video in
`website/public/images/screenshots/demos/`, and brand images in `marketing/assets/png/`. The live sites are the
best current view of the demos.

## 11. What changed since the last brief

- **It's live and public.** www.loomwork.link, seven demo sites, the Admin UI and the API run on Railway; the
  source is public at github.com/sirforce/loomwork. The page should drop "private" and "not live" and add the
  links in section 1.
- **Much more product:** forms with a pipeline, commerce, an audit log, themes, banners, social sharing, media
  metadata, an MCP server and CLI tooling; two more demos (seven in all, on five frameworks).
- **Numbers:** code from about 116,700 to about 279,000 lines; tests run from 2,082 to 5,180 (plus 9,720
  end-to-end checks); commits from 110 to 441; implemented specs to 50.
- **New "How it was built" material:** the verification loop and what it caught, live Lighthouse scores, and
  eight product videos. The interlinks are in place on the Loomwork side: every Loomwork site's footer says
  "Made by Brent Ferree" and links to https://brentferree.com/loomwork, so that page should link back to
  https://www.loomwork.link, the demos and the repository.

### Update, 19 December (night): copy and sync between environments, built and waiting

- **What it is:** the "Built on 19 December, not yet live" entry in section 3. It is on a branch
  (`feat/078-environment-sync`) in the private development repository. **Not merged, not public, not deployed.**
  The page may say it is built and tested and coming next; it must not say it is live, and must not point to
  documentation on www.loomwork.link (the page is not published yet).
- **How it went:** planned in an interview first (eight decisions, all Brent's), then built in one unattended
  run: a spec, tests first, an authorization matrix, a fresh-install proof, a review by a separate agent, a
  browser test. 52 files, about 5,100 lines added.
- **Numbers:** tests run from 8,648 to 8,981; fresh-install proofs from 13 scripts and 584 checks to 14 and
  639; browser tests from 15 to 20.
- **The story worth telling** is in `process-learnings.md`, "One feature, three nets": three different kinds
  of check each caught something the other two could not have.
- **Media:** five new screenshots in `marketing/screenshots/078/` (section 10).

### Update, 19 December: eleven features, merged, published and deployed

- **What shipped:** the "Added on 19 December" list in section 3. All of it is on production (11 Railway
  services redeployed, the worker first because it runs the migrations) and in the public repository.
- **How it was built is the story.** One handoff document, one set of gates for every item, and an independent
  review by a separate agent before every commit. `portfolio/process-learnings.md` has a new section, "Eleven
  features in one run, each behind the same gates", written for this page: the gates and why each earned its
  place, a table of what the reviews caught, the test that sweeps every route instead of sampling, what went
  wrong on the builder's side, and the two bugs Brent found in two minutes on production that 2,700 tests had
  passed over.
- **Numbers:** code from about 306,000 to about 350,000 lines; tests run from 6,222 to 8,648 (plus 584
  fresh-install checks and 15 Admin browser tests); commits from 654 to 682; implemented specs from 50 to 62.
- **Everything through the API.** A rule Brent set mid-run: each feature must be doable with an API key alone,
  with a test that proves it. The Admin UI is one client of those routes.
- **One item on hold:** interface dictionaries per locale (words like "Read more" managed in the CMS instead of
  hard-coded in each starter). Not started; Brent paused it to ship the rest.
- **New media:** 34 screenshots under `marketing/screenshots/065/`, named by item (`01-` to `11-`), all from a
  local test install with made-up data. Good ones for the page: `11-admin-stale-draft-dialog.png` (a refused
  save with the differences), `11-admin-editing-read-only.png`, `10-admin-docs-tree.png`,
  `09-admin-import-report.png`, `08-admin-item-visitor-access.png`, `06-admin-review-panel.png`,
  `05-card-latin.png` and `05-card-arabic.png` (generated share cards), `04-two-factor-setup-qr.png`,
  `03-review-chain-one-of-two-decided.png`, `01-pipeline-variable-picker.png`.

### Update, 18 December

- **Two security reviews, everything found is fixed and live.** See the new entries in section 7 for the story
  and its lessons, and "Security built in" in section 3 for what the product now does. Headline: the dependency
  audit shows 0 critical and 0 high advisories (from 10 and 137), and all code findings from both reviews are
  closed. The API moved to Fastify 5, the Admin UI to Next.js 16.5 and better-auth 1.7, the Astro sites to
  Astro 7, and the API and Admin UI to zod 4.
- **Numbers:** code from about 279,000 to about 298,000 lines; tests run from 5,180 to 6,019, plus 203 against
  a real database; commits from 441 to 609; documentation to 275 files.
- **Shopping works on every demo store** in payment-provider test mode: all seven demos and the Loomwork
  site's own store take a test payment end to end. No real money can change hands.
- **Sample photos** that had come from another product's photo directory were replaced with CC0 or
  public-domain photos (16 images across four demos), swapped in place on the live sites.
- **The Admin post editor bugs** from the first brief are fixed; post creation can be featured.
- **Polish from using the live product:** shop tiles have proper inner spacing in the framed card styles; the
  Admin UI keeps you in Production when you switch tenant; the sites call the API over the platform's private
  network.
- **Housekeeping:** the repository went from 123 branches and 60 worktrees to `main` plus one working branch;
  GitHub Actions run only when started by hand.

### Update, 18 December (evening): backups, and the rehearsal before publishing

- **Backups and restore were rebuilt** (spec 064): checksums and Verify, complete backups, encrypted personal data
  and secrets with a password that is never stored, a careful restore with a typed confirmation and a safety
  backup, restoring single items from a large backup, and rules for what may cross into another environment.
  See "Back up and move content" in section 3.
- **A rehearsal of the new-user path before the first publish** found and fixed eleven defects that 6,222 passing
  tests could not see. This is the most shareable story of the day: see the new entries in section 7 and the
  last section of `portfolio/process-learnings.md`, which is written to be quoted (what was done, a table of
  what it found and why nobody had noticed, what to take from it, and what went wrong on our side).
- **Hardened images:** a scan of the built images led to removing the package manager from every running image;
  critical advisories per image went from 1 to 0 and high from 37 to 3.
- **Packages are published** (18 December, version 0.1.0): `npx create-loomwork-site` works for anyone, and
  `Loomwork.Client` is on NuGet. After publishing, the whole new-user matrix was run again against the public
  registries: all 13 combinations install, build, serve a page and pass their own tests. The npm scope is
  `@loomwork-cms` (the shorter name was taken by an unrelated project a month earlier).
- **Numbers:** code from about 298,000 to about 306,000 lines; tests run from 6,019 to 6,222; database tests
  from 203 to 282; commits from 609 to 654.
- **Fixed for people using the Admin UI:** dialogs now fit the window (the restore dialog's buttons had fallen
  below the bottom of a laptop screen), and pages no longer reload themselves once after opening.

### Messages the numbers support

Short, checkable claims for the project page or launch posts:

- "Reviewed twice the day after launch; every finding fixed and deployed within a day."
- "6,222 tests and 282 database tests pass; 9,720 browser checks per end-to-end run."
- "Before publishing, every starter kit was installed, built, run and tested from scratch with npm, pnpm and
  Yarn: 13 combinations, all passing. The rehearsal found 11 defects that 6,222 passing tests could not."
- "No critical or high advisories in production dependencies" (dated 18 December 2026; it will drift).
- "Seven demo sites on five frameworks, plus the website, all running on the product."
- "About 306,000 lines, 654 commits, 50 specifications implemented."

## 12. Not for the public page

- **Security:** every finding from the two reviews is fixed and deployed, so the story in section 7 can be told.
  Keep it at that level: what kind of problem, that it was found and fixed, and what was learned. No request
  recipes, header names or step-by-step detail, and nothing from the private notes in `internal/`. One fix has
  not been watched on production yet (the signed audit actor needs someone to save something in the Admin UI).
- **Copy and sync (spec 078)** is not live. Do not link to its documentation or say it can be tried on the
  demo. How a package is proven to come from the source, and how sibling environments are recognised, stay in
  the repository's docs: say only that a sync works between environments of one tenant and that nothing moves
  that was not checked. Open for Brent: whether a sync should fire a webhook, whether "Replace all" should be
  per kind, and when to merge and deploy.
- **Packages:** published on 18 December at 0.1.0, so install commands can be shown. Say "0.x, may change";
  don't call it stable or 1.0.
- **Backups and restore:** describe what the product does, not how environments are told apart or how the
  encryption is keyed; that detail stays in the repository's docs.
- **Workflow, scheduling, preview links and bulk operations** work through the API, with identities, since
  19 December (spec 051). The Admin UI has screens for review notes, form review steps and review links by
  email; it still has no screens for content workflow pipelines, scheduling or version history. Say "in the
  API" for those.
- **Security found along the way (19 December):** five issues in code that already existed were found and
  fixed during the run, and are in the public CHANGELOG. Tell it at the level of the table in
  `process-learnings.md`: what kind of problem, that a review or a proof found it, that it was fixed. No
  request recipes. The handoff document with the details is kept out of the public repository.
- **Two-factor sign-in** is now required for super admins on production. Don't show the setup QR from
  production; the screenshot in `marketing/screenshots/065/` is from a test install.
- **Demo checkout** works on every demo store, in test mode only (see section 11). Never suggest real money can
  change hands.
- **Demo visitor credentials** are shown on the website by design; don't copy them onto brentferree.com.
- **Commit dates:** git shows only four distinct commit dates, so "days of work" can't be derived from history.
- **Brent to decide or do:** whether to anonymise IPs in PostHog; GitHub private vulnerability reporting on the
  public repository (SECURITY.md points to it and it is off); Google sign-in for the Admin UI. The older
  repository `sirforce/cms` is now private and kept as an archive: don't link to it.
- **Lighthouse scores are from 17 December.** They were not measured again after the security headers and
  framework upgrades; say the date if they are quoted.
- **Other products:** don't name the product the old photos came from, or any other CMS or form product.
- **Marketing copy** in `marketing/` still has `[[LINK]]` and `[[OWNER: …]]` placeholders, including a founder
  quote Brent has to write.
- All people and businesses in the demos and videos are fictional; photos are openly licensed (credits in
  `samples/<set>/media/CREDITS.md`).
