# Loomwork: project brief

Measured 17 December 2026 on branch `feat/launch-live-demos`, the day Loomwork went live. This is a
significant refresh of the earlier 17 December brief; section 11 lists what changed.

## 1. Summary

- **Name:** Loomwork (repository folder: `cms`)
- **What it is:** a self-hosted, open-source headless content management system. Teams model their content
  (pages, blog posts, collections, forms, products), edit it in a web admin, and deliver it through a REST API
  to any website or app. It is built for developers and agencies who run sites for several clients, each with
  its own development, staging and production environments.
- **Version:** 0.1.0 (API, Admin UI, client libraries); no tagged releases yet
- **Status:** open source and live. The server is AGPL-3.0 with a commercial license available; the client
  libraries, starter kits and samples are MIT. The website and seven demo sites run on Railway. Packages are not
  yet published to npm or NuGet.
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
- **Known issue:** creating a new post from the Admin UI currently fails, and drafts can't be opened in the
  post editor. A fix is in progress (see section 12).

**Forms (spec 053)**
- A drag-and-drop form builder: 21 input types, steps, conditional logic, calculated fields and endings that
  change with the answers; undo and keyboard shortcuts
- A processing pipeline per form, designed visually: branch, tag, score, assign with a deadline, notify, review
  with approve and reject exits
- An inbox of entries with status, disposition, notes and assignment; reports; CSV export
- Rendered on every starter by a shared MIT engine (`@loomwork/forms`, with a C# port for ASP.NET Core);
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
- Client libraries: `@loomwork/client` (TypeScript) and `Loomwork.Client` (.NET 8 and 11)

**Build with it, including with AI agents (specs 054-055)**
- Five starter kits (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core), each with SEO head tags, sitemaps,
  redirects, preview mode, webhook cache refresh, themes, forms, cart and pluggable cookieless analytics
- `create-loomwork-site` scaffolds a site from any starter and sample; `loomwork codegen` generates TypeScript
  or C# types from the content model
- `@loomwork/mcp`: an MCP server so AI coding agents can read the content model and create drafts (publishing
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

**Back up and move content**
- One package format for full backups, selective exports and single items, importable anywhere (merge, skip or
  replace, with a dry run); nightly backups to a private bucket; a sample-content gallery with a dry run

**API only, not usable yet**
- Version history, scheduling, approval workflows, preview links and bulk operations exist in the API, but have
  no Admin UI yet (spec 051).

## 4. Numbers

| | |
|---|---|
| Code | About 279,000 lines in 1,787 files: TypeScript 213,011, CSS 21,473, JavaScript 18,610, C# 14,817, Astro 3,846, Vue 2,221, Svelte 2,175, SQL 1,709, Shell 561, Razor 504 |
| Of which tests | 73,035 lines |
| Tests run | **5,180 passed, 0 failed**, 17 Dec 2026, across 13 suites: API 1,159, Admin UI 879, Nuxt 613, SvelteKit 610, ASP.NET Core 473, Next.js 396, Astro 332, website 273, samples 231, MCP 76, scripts 60, forms 49, client 29 |
| End-to-end | 9,720 browser checks per showcase run (Playwright, all eight sites and the Admin UI); the last two runs had no failures |
| Live Lighthouse | Accessibility, best practices and SEO 100 on all eight sites; desktop performance 99-100; mobile performance 87-100 |
| Commits | 441, first commit 30 Jan 2026 |
| Specifications | 50 implemented, 5 open |
| Releases | None tagged (0.1.0) |
| Documentation | 261 files, 45,816 lines (specs, developer guide, READMEs, runbooks, launch kit) |

Lines are physical lines in git-tracked files by extension, with dependency and build folders left out; the
test counts are from actual runs on 17 December 2026, not a count of test functions.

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

1. **Fix the Admin post editor** (new posts, drafts, reused slugs) and smaller Admin issues the video recording
   found; in progress
2. **Identities for workflow, scheduling, preview links and bulk operations** (spec 051), then their Admin UI
   screens and version history in the UI
3. **Schema editing in the Admin UI** (today schemas come from the API and sample packages)
4. **Finish the launch** (spec 052): payment test keys on the demo stores, publishing the npm and NuGet packages
5. **The rest of 054 and 055:** more agent tooling and the conversion site
6. A breached-password check (documented as planned)

## 10. Media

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

### Update, 17 December (evening)

- **Security review and fixes.** An independent review of the whole stack (run by a separate AI agent, briefed
  as an outside researcher, a senior engineer weighing adoption, and an agency manager) checked the API, Admin,
  forms pipeline, starters and live sites. Already fixed and deployed: pending invitation tokens no longer shown
  to team members, the Admin's content proxy follows the role table, tenant checks on the key routes, a guard
  that refuses an edit when another tab has switched environment, and patched `fast-jwt` and `fast-xml-parser`
  (critical advisories). The forms pipeline held up: server-side validation, no cross-site scripting path from a
  submission into the Admin, formula-safe spreadsheet export, and working spam controls. The remaining fixes are
  being made now in a separate session; see section 12 before writing about them.
- **Sample photos** that had come from another product's photo directory were replaced with CC0 or public-domain
  photos (16 images across four demos), swapped in place on the live sites without re-importing their content.
- **Shopping works end to end** on the Volta demo in payment-provider test mode (no real money).
- **The Admin post editor bugs** listed in the last brief are fixed and deployed.
- **Commits:** 514.

## 12. Not for the public page

- **Security findings not yet fixed must not be described publicly** (no route names, no attack steps, no list
  of open issues) until the fixes are deployed. Writing that a review happened, what it praised, and what is
  already fixed is fine. Brent's Loomwork session will say when the rest is live.
- **Workflow, scheduling, preview links and bulk operations** exist in the API only (spec 051); don't show them
  as working.
- **Demo checkout** works on Volta only, in test mode; the other stores still stop at a notice. Don't claim
  every demo store takes payments.
- **Demo visitor credentials** are shown on the website by design; don't copy them onto brentferree.com.
- **Commit dates:** git shows only three distinct commit dates, so "days of work" can't be derived from history.
- **Brent to decide or do:** whether to anonymise IPs in PostHog (cookieless tracking is now on in the project;
  the sites are being switched to it); the older public repository `sirforce/cms` still names the product the API was first modelled on.
- **Marketing copy** in `marketing/` still has `[[LINK]]` and `[[OWNER: …]]` placeholders, including a founder
  quote Brent has to write.
- All people and businesses in the demos and videos are fictional; photos are openly licensed (credits in
  `samples/<set>/media/CREDITS.md`).
