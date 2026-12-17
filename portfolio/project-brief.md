# Loomwork: project brief

Measured 17 December 2026 on branch `feat/loomwork-foundation`. This is a refresh of the 16 December brief;
section 11 lists what changed.

## 1. Summary

- **Name:** Loomwork (repository folder: `cms`)
- **What it is:** a self-hosted, open-source headless content management system. Teams model their
  content (pages, blog posts, collections), edit it in a web admin, and deliver it through a REST API
  to any website or app. It is built for developers and agencies who run sites for several clients,
  each with its own development, staging and production environments.
- **Version:** 0.1.0 (API, Admin UI, `@loomwork/client` and `Loomwork.Client`); no tagged releases yet
- **Status:** in development, private. Planned for release as open source: the server under the AGPL-3.0 (with a commercial license available), the client libraries and starter kits under MIT.
- **Tagline:** "Weave your content. Ship it anywhere."
- **Links:** none public. The domain loomwork.link is chosen but not live; the repository is private
  (`sirforce/loomwork`).

## 2. Why it exists

Hosted headless CMS services charge per seat and per environment, and keep the content on their
servers. Loomwork gives the same workflow (structured content, an editing UI, an API for any
front end) as software you run yourself. It adds multi-client and multi-environment management for
agencies, and makes search and sharing metadata (SEO, Open Graph, schema.org, answers for AI search)
part of the content model rather than an afterthought.

## 3. Features and capabilities

**Model and manage content**
- Pages with typed schemas (page types), including components, section pickers and repeaters
- Collections: simpler typed lists such as FAQs, products or locations, with numeric item IDs
- Blog posts with authors, categories and tags
- A rich text editor (Tiptap) and fields for text, numbers, dates, dropdowns, media and references
- Content in several locales, with fallback to the default locale
- A media library with upload, search and type filters; files go to Azure Blob storage or any
  S3-compatible service, and to the Azurite emulator locally

**Search, sharing and AI answers (SEO, Open Graph, JSON-LD, AEO)**
- An SEO tab on every item: title, description, focus keyword, canonical, noindex/nofollow, share
  image, search and social previews, and a checklist
- Site-wide SEO settings, a redirect manager (including wildcards and 410 Gone) and an SEO audit
- Every API response carries a ready-to-render `seo` block: meta and link tags, Open Graph and X
  cards, hreflang alternates and schema.org JSON-LD (WebSite, Organization, Article, FAQPage, HowTo,
  BreadcrumbList and per-type mappings)
- Answer summaries for AI search, `llms.txt` and `llms-full.txt`, robots.txt, a sitemap index and RSS

**Deliver content**
- REST API under `/v2/` with read and write keys per environment; drafts need a write key
- Pagination, draft preview, and reference expansion (`levels`) that follows the schema into
  sections, components and repeaters and expands both page and collection references
- Webhooks on content events, signed, with delivery history
- Writes can run as background jobs (BullMQ on Valkey)
- Interactive API reference (OpenAPI 3.1, Scalar viewer) at `/docs`
- Client libraries: `@loomwork/client` (TypeScript) and `Loomwork.Client` (.NET 8 and 11), with
  head-tag rendering

**Back up and move content**
- One package format for full backups, selective exports and single items; any of them can be
  imported into any environment or installation (merge, skip existing or replace, with a dry run)
- Media files travel inside the package and references are remapped on import

**Administer clients and teams (Admin UI)**
- Tenants (client organizations), each with development, staging and production environments whose
  content is fully isolated in the API
- Users with roles per environment (Owner, Admin, Editor, Viewer); invitations by email
- Sign-in with email and password or Google; password change and reset; email verification
- API key management with rotation, an audit log, tenant branding, and light and dark themes
- A dashboard with content counts and recent activity, and a super-admin area with reporting

**Starter kits and sample content**
- Five demo sites that render the sample content, each with SEO head tags, sitemaps, redirects,
  preview mode, webhook-driven cache refresh and light/dark themes: Next.js, Astro, Nuxt, SvelteKit
  and ASP.NET Core
- Five sample content sets with media and related items: a coffee roaster (Ember & Oak), a travel
  magazine (Wayfarer Journal), a SaaS product (Relay), a restaurant with events (Harbor Table) and a
  creative agency (Northlight Studio)

**Run it**
- `docker compose up` starts the whole product (two databases, Valkey, Azurite, API, worker, Admin
  UI) and creates an admin and a demo tenant; `pnpm demo` adds a sample set for the starters
- Deployment templates for a Docker host, Azure, AWS, Google Cloud, Fly.io, Render and Railway

**Marketing and documentation**
- A marketing website with a developer guide (18 pages, from quick start to deployment), a blog,
  and its own `llms.txt` and RSS
- A launch kit: messaging, press kit, launch posts and generated brand images

**API only, not usable yet**
- Version history, scheduling, approval workflows, preview links and bulk operations exist in the
  API, but their routes don't yet know which Admin UI user is calling, and there is no UI for them.
  This is spec 051.

## 4. Numbers

| Measure | Value |
|---------|-------|
| Code | 116,700 lines in 859 files: TypeScript 97,164, JavaScript 4,646, CSS 4,299, C# 3,896, Astro 3,159, SQL 1,361, Vue 675, Svelte 616, Shell 539, Razor 334 |
| Of which tests | 28,684 lines |
| Tests run | 2,082 passed, 0 failed on 17 Dec 2026 (breakdown below) |
| Smoke tests | Each starter against a live demo API: Next.js 13 checks, Astro 11 (2 skipped by design in a static build), Nuxt 55, SvelteKit 55, ASP.NET Core included in its 133 |
| Browser tests | 7 Playwright end-to-end tests of the Admin UI against an isolated Docker stack: 7 passed on 17 Dec 2026 |
| Commits | 110, from 30 Jan 2026 to 17 Dec 2026, on 3 active days |
| Releases | None tagged; all changes are under "Unreleased" in the changelog |
| Documentation | 181 files, 36,376 lines (specs, guides, the developer guide, READMEs, launch kit) |

Tests run on 17 Dec 2026: API 867 unit and integration tests plus 70 against a real database; Admin UI
369; TypeScript client 18; .NET client 15; starters: Next.js 42, Astro 33, Nuxt 213, SvelteKit 213,
ASP.NET Core 133; website 58; sample content 51.

Lines are physical lines in git-tracked files, by extension, with dependency and build folders left
out (Vue, Svelte and Razor were counted separately because the stats script doesn't know them).
Test cases in source are counted by pattern, so a parameterised test counts once.

## 5. Types of code

- **TypeScript (API):** the content API, workers, storage drivers, SEO engine, export and import, tests
- **TypeScript/React (Admin UI):** the Next.js admin, its server routes and tests
- **TypeScript, Vue, Svelte, Astro, JavaScript (starters):** the Next.js, Nuxt, SvelteKit and Astro
  demo sites and their smoke tests; Astro also builds the marketing website
- **C# and Razor:** the .NET client library and the ASP.NET Core starter
- **SQL:** database migrations and initialisation
- **Shell:** the demo and end-to-end stacks, and deployment helpers
- **CSS:** brand tokens and site styles

## 6. Architecture

```
  Websites / apps ──REST (read key)──▶  Loomwork API (Fastify) ──▶ PostgreSQL (content DB)
  (starters, clients)                        │   ▲                 one organization per environment
                                   jobs ▼    │   │ webhooks out
                                  Valkey (BullMQ) ──▶ Worker (writes, webhooks, scheduled jobs)
                                             │
                                  Object storage: Azure Blob / Azurite, or S3-compatible

  Editors ──browser──▶ Admin UI (Next.js) ──▶ PostgreSQL (admin DB: users, tenants, keys, audit)
                            └── /api/cms proxy ──(the environment's own key)──▶ API
```

- **API:** Node.js 20+, TypeScript, Fastify 4, Prisma, PostgreSQL 15, BullMQ on Valkey, Zod
- **Admin UI:** Next.js 16, React, shadcn/ui and Tailwind CSS, BetterAuth, Prisma 7, Resend for email
- **Isolation:** each Admin environment is its own organization in the API. The Admin UI provisions it
  over an internal route and keeps its keys encrypted (AES-256-GCM).
- **What leaves the server:** webhook calls to URLs the user sets, email through Resend, media to the
  configured storage, and Google sign-in if enabled. The API reference page makes no third-party calls.

## 7. How it was built

- Planned first: numbered specifications written before implementation and moved to
  `specs/implemented/` when done. Spec 038 is the open-source launch roadmap; 039, 041, 049 and 050
  came out of it.
- Test-driven: a failing test before each change. Database tests run only against databases whose
  names end in `_test`. That guard was added after an early test run wiped a development database
  (it was restored).
- Built with Claude Code as the main implementer, with Brent directing. For this phase, Claude ran
  parallel agents in separate git worktrees: one per pair of starter kits, plus the samples, website,
  marketing and deployment work. Their reports of API gaps (references not expanded, missing envelopes,
  wrong counts, invalid RSS) were fixed in the API test-first, and every starter was re-run against
  the fixed API.
- CI on GitHub (private) runs type checks, all test suites, the database tests, the starters,
  production builds and a dependency licence audit that admits only permissive licences.

## 8. Changelog

No tagged releases yet; everything is under **Unreleased** in `CHANGELOG.md`, grouped as Added,
Changed, Removed, Fixed and Security. The latest work:

- **Added:** five starter kits; sample content sets; SEO, sharing, JSON-LD and AEO (spec 039);
  storage drivers with Azurite (041); per-environment provisioning and isolation (049); export, backup
  and restore (050); TypeScript and .NET clients; the one-command Docker run and the demo stack;
  deployment templates; the marketing website, developer guide and launch kit; Loomwork branding and
  dark mode in the Admin UI; Playwright end-to-end tests and database-backed API tests
- **Fixed (from the starters' reports):** schema-aware reference expansion; taxonomy responses,
  collection counts and page titles; feeds that use the site settings and valid RSS; one FAQPage
  JSON-LD node per page; a blank API reference in production; webhooks that never fired; drafts
  readable with a read key
- **Security:** keys travel in the Authorization header; drafts need a write key; tokens are removed
  from logged URLs; environment keys are stored encrypted

Before that, the changelog records specs 001-037: API foundation, content APIs, jobs, media,
webhooks, feeds, localization, workflow features, monitoring, the Admin UI, API docs, key rotation,
access control, UI guidelines and the integration-test harness.

## 9. What's planned

From `specs/038-open-source-launch-roadmap.md` and `specs/051`, checked against the code. Most of the
roadmap in the previous brief has shipped and moved to Features. What remains:

1. **Identities for workflow, scheduling, preview links and bulk operations** (spec 051), then their
   Admin UI screens, plus version history in the UI
2. **Schema editing in the Admin UI** (today schemas come from the API and sample packages)
3. **A `create-loomwork` scaffolding command** for the starters
4. **Launch:** make the repository public, go live on loomwork.link, publish the npm and NuGet packages
5. Audit-log retention cleanup and a breached-password check (documented as planned)

## 10. Media

Captured in this run (17 Dec 2026) from a local demo stack with the Ember & Oak sample content, by
`portfolio/capture.mjs` (re-run it to refresh). The signed-in user is the demo account "Loomwork Admin".
The people, businesses and addresses in the sample content (for example the author Maren Holt) are
fictional; photos are openly licensed (credits in `samples/<set>/media/CREDITS.md`).
Light and dark versions exist where a `-dark` file is listed.

Folder: `portfolio/media/` (1440 × 900 JPEG)

| File | Caption | Shows |
|------|---------|-------|
| `admin-dashboard.jpg`, `-dark` | Dashboard | Content counts and recent activity for one environment |
| `admin-pages.jpg`, `-dark` | Pages | Pages of every type with status and filters |
| `admin-page-editor.jpg`, `-dark` | Editing a page | Typed fields, sections and media on the "about" page |
| `admin-page-seo.jpg`, `-dark` | SEO tab | Title, description, focus keyword, search preview and a 7-of-7 checklist |
| `admin-post-editor.jpg` | Editing a post | A blog post with status, author, category and the rich-text editor |
| `admin-collections.jpg` | Collections | The collections of the sample site with item counts |
| `admin-media.jpg`, `-dark` | Media library | Sample photos and generated graphics |
| `admin-environments.jpg` | Environments | Development, staging and production for the Demo tenant |
| `admin-backups.jpg`, `-dark` | Backups & transfer | Backups, selective export and import in one place |
| `admin-seo-settings.jpg` | SEO settings | Site name, base URL, sharing image, X handle, post URL pattern and organization data |
| `admin-redirects.jpg` | Redirects | Redirect rules, including wildcards and 410 Gone |
| `api-docs.jpg` | API reference | The OpenAPI reference served at `/docs` |
| `website-home.jpg` | Marketing site | The loomwork.link home page (local build) |
| `website-guide.jpg` | Developer guide | The guide's start page |
| `mark-light.svg`, `mark-dark.svg`, `app-icon.svg` | Loomwork mark | The logo on light and dark, and the app icon |

Starter screenshots, captured by each starter's `scripts/screenshots.mjs` on 16-17 Dec 2026:
`starters/{nextjs,astro,nuxt,sveltekit,aspnetcore}/screenshots/`, with the home page, a blog post
and the FAQ page in light and dark, at desktop and mobile sizes (12 per starter, JPEG).

Brand images for social and launch posts are in `marketing/assets/png/`.

## 11. What changed since the last brief (16 Dec 2026)

- **Roadmap delivered:** storage with Azurite, SEO/sharing/JSON-LD/AEO, isolation per environment,
  export/backup/restore, both clients, five sample sets, five starters, the Docker one-command run,
  deployment templates, the marketing site and developer guide, and the launch kit. The previous
  "What's planned" list is now mostly in Features.
- **The Admin UI is rebranded** as Loomwork, with dark mode; the dashboard counts work; media
  uploads work locally.
- **Numbers:** code from 74,283 to about 116,700 lines; tests run from 1,016 to 2,082, plus smoke and
  browser tests; commits from 21 to 110.
- **All screenshots are new.** The three pre-rebrand shots that showed a personal name were removed.

## 12. Not for the public page

- **No public links yet:** the repository is private, loomwork.link is not live, and no packages are
  published. Brent decides when.
- **Workflow, scheduling, preview links and bulk operations** should not be shown as working features
  until spec 051 is done (they exist in the API only).
- **An older public repository** (`sirforce/cms`) still has history that names the third-party product
  this API was first modelled on. Brent may want to make it private or delete it before launch.
- **Unchecked:** a trademark search for "Loomwork", and npm, NuGet and GitHub name availability.
- **Marketing copy** in `marketing/` has `[[OWNER: …]]` and `[[LINK]]` placeholders, including a founder quote that
  Brent has to write himself.
- **Product Hunt shot 5** (workflow and scheduling) can't be captured until there is a UI for it; the
  SEO tab is the suggested substitute.
