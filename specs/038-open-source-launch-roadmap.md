# 038 - Open Source Launch Roadmap

**Product:** Loomwork · **Domain:** loomwork.link · **Brand:** [`brand/`](../brand/README.md)

## Overview

> **Licensing changed (17 Dec 2026):** the server is now AGPL-3.0-only with a commercial license, and the
> clients, starters, samples and deploy templates stay MIT. See `LICENSING.md`. MIT mentions below are historical.

Turn the CMS into a complete, open source offering that anyone can
clone, run locally with one command, build sites on, and deploy to the cloud of
their choice. This spec is the roadmap: it identifies the features, groups them
into follow-up specs (039-048), and sets the order of work. Each follow-up spec
gets written in full, and implemented with TDD, before its phase starts.

### Goals

1. **Search and sharing built in**: SEO, AEO (answer engine optimization),
   schema.org JSON-LD, and Open Graph/X card tags, managed in the Admin UI.
   The API returns them ready to render.
2. **Runs anywhere**: `docker compose up` gives a working CMS, Admin UI, sample
   content and local file storage, with no cloud accounts needed. Deploy guides
   and templates cover the major clouds.
3. **Starter kits**: deployable sample sites for Next.js, Astro, Nuxt, SvelteKit
   and ASP.NET Core, all driven by the same sample content.
4. **Truly open**: MIT license, open source dependencies only, contributor docs,
   CI, published Docker images and client packages.
5. **Ready to launch**: product name, brand, website, docs and a full
   marketing kit.

### Non-goals (for this roadmap)

- A hosted SaaS offering or billing
- GraphQL API (REST only; revisit after launch)
- Visual page builder / drag-and-drop layout editor

---

## Gap Analysis

| Area | Today | Needed |
|------|-------|--------|
| SEO fields | `seoTitle`, `seoDescription` on posts only | On pages, posts and collection items, with site and type defaults |
| Canonical / robots meta | None | Per item, plus environment-wide `noindex` for non-production |
| Redirects | None | Redirect manager, plus automatic 301s when a slug changes |
| Sitemap | Blog posts only (`/feeds/sitemap/`) | Sitemap index covering pages, posts and collections, with `hreflang` |
| robots.txt | None | Generated per environment, with AI-crawler controls |
| Open Graph / X cards | None | Per-item fields, inheritance, generated share images, previews |
| JSON-LD | None | Schema.org mapping per content type, served by the API |
| AEO | None | Answer summaries, FAQ blocks, `llms.txt`, Markdown endpoints |
| Storage | Cloudflare R2 (S3 protocol) only; no local option | Pluggable: Azure Blob + any S3-compatible; Azurite locally |
| Client SDKs | None of our own | TypeScript client (npm), .NET client (NuGet) |
| Starter sites | None | Five frameworks |
| Sample content | Minimal seed (2 pages, 2 posts, 1 FAQ) | Realistic demo site content pack |
| Licensing / community | No LICENSE, README or contributor docs | Full OSS repo setup |
| Deployment | Local Docker only | Guides and templates per cloud |
| API reference docs | Removed (was third-party docs) | Our own, generated from OpenAPI |

---

## Feature Plan

### A. SEO (spec 039)

**Content model.** Every page, post and collection item gets an optional `seo` group:

| Field | Notes |
|-------|-------|
| `title` | Max 60 chars recommended, 255 hard limit; falls back to the content title |
| `description` | Max 160 recommended, 500 hard limit; falls back to the summary |
| `canonical_url` | Optional override; defaults to the item's public URL |
| `robots` | `index`/`noindex`, `follow`/`nofollow`, `max-image-preview` |
| `focus_keyword` | Used only by the editor's checklist |

**Inheritance:** site defaults → content-type defaults → item. Title templates per type (e.g. `{title} | {site_name}`).

**Site SEO settings** (per environment): site name, base URL, default share
image, title separator, organization details (name, logo, social profiles).
Non-production environments default to `noindex` so staging never gets indexed.

**Redirects.** A redirect manager (301/302/410, wildcard and regex rules, hit
counts). Changing a published slug creates a 301 automatically. The API exposes
`GET /v2/redirects/` so sites can apply them at the edge or in middleware.

**Sitemaps.** `/v2/feeds/sitemap/` becomes a sitemap index with child sitemaps
per content type, `lastmod` from the real update time, `hreflang` alternates for
localized content, and image entries.

**Editor experience (Admin UI).** An SEO tab in every editor:
- Search result preview (desktop/mobile), with character counters
- Checklist: title/description length, focus keyword placement, missing alt
  text, heading structure, internal links, duplicate titles in the environment
- Site-wide **SEO audit** report: missing descriptions, duplicate titles,
  missing alt text, broken internal links, orphan pages

### B. Social sharing: Open Graph and X cards (spec 039)

- Per-item `og_title`, `og_description`, `og_image`, `og_type`, `twitter_card`,
  inheriting from the SEO fields and then site defaults
- **Generated share images**: a template (logo, title, brand colors from tenant
  branding) is rendered to a 1200×630 PNG when no image is set, cached in storage
- **Share previews** in the editor: Facebook/LinkedIn, X, Slack/Discord, iMessage
- Image guidance: warn when the image is under 1200×630 or not 1.91:1

### C. Structured data: schema.org JSON-LD (spec 040)

- **Built-in mappings**: `WebSite` (with `SearchAction`), `Organization`,
  `BreadcrumbList` on every page; `BlogPosting` for posts; `Person` for authors;
  `FAQPage` for FAQ blocks/collections; `HowTo`, `Product`, `Event`,
  `LocalBusiness`, `Article` available to page types
- **Mapping UI** on page types and collections: choose a schema.org type, then
  map content fields to its properties (e.g. `headline ← title`,
  `image ← hero_image`)
- Validation against the schema.org vocabulary and Google's rich-result
  requirements, shown in the editor; a "test in Rich Results Test" link
- Output is a list of JSON-LD objects in the API response (see E)

### D. AEO: answer engine optimization (spec 040)

Making content easy for AI assistants and answer engines to find, quote and attribute:
- **Answer summary** field ("In short…"): a 40-60 word direct answer, rendered
  near the top of the page and used for `description` when none is set
- **FAQ and How-to blocks** as components, emitting `FAQPage`/`HowTo` JSON-LD
- **`llms.txt` and `llms-full.txt`** generated per environment (site summary and
  key pages; full Markdown corpus)
- **Markdown endpoint**: any page or post as clean Markdown (`?format=md`), for
  `llms-full.txt` and for agents fetching content
- **Authorship and freshness**: author profiles with credentials and `sameAs`
  links (`Person` JSON-LD); `datePublished`/`dateModified` always present
- **AI-crawler controls** in robots.txt per environment (allow/deny GPTBot,
  ClaudeBot, PerplexityBot, Google-Extended, CCBot, and others)

### E. API delivery of head tags (specs 039-040)

Every page, post and collection item response gains a resolved `seo` block, so a
site can render the `<head>` without knowing any CMS rules:

```json
"seo": {
  "title": "Cold Brew Guide | Ember & Oak Coffee",
  "description": "…",
  "canonical": "https://example.com/guides/cold-brew",
  "robots": "index,follow,max-image-preview:large",
  "open_graph": { "title": "…", "description": "…", "image": "…", "type": "article" },
  "twitter": { "card": "summary_large_image" },
  "alternates": [{ "hreflang": "fr", "href": "…" }],
  "json_ld": [{ "@context": "https://schema.org", "@type": "BlogPosting" }]
}
```

Also: `GET /v2/seo/site/` (site settings and defaults), `GET /v2/robots.txt`,
`GET /v2/llms.txt`, and `GET /v2/redirects/`.

### F. Storage adapter with Azurite locally (spec 041)

- `StorageDriver` interface (put, get, delete, signed URLs, public URL) with two backends:
  - **Azure Blob**: Azurite locally (MIT, Microsoft's official emulator), Azure Storage in the cloud
  - **S3-compatible**: AWS S3, Cloudflare R2, Backblaze B2, DigitalOcean Spaces, and self-hosted S3
- Chosen by `STORAGE_DRIVER=azure|s3`; local default is `azure` with Azurite in
  `docker-compose.yml`, so uploads work out of the box (they fail today without
  real R2 credentials)
- Existing R2 code becomes the S3 backend; integration tests run against Azurite in CI
- Image transformation stays optional (Imageflow); add a lightweight built-in
  resize path (`sharp`, Apache-2.0) so thumbnails and share images work without it

### G. Client SDKs (spec 042)

- **TypeScript client** (`@loomwork/client` on npm): typed pages/posts/collections/seo,
  pagination helpers, preview mode, works in Node, browsers and edge runtimes
- **.NET client** (`Loomwork.Client` on NuGet) for the ASP.NET Core starter
- Both generated in part from the OpenAPI spec, with hand-written ergonomics

### H. Starter kits (spec 043)

Five starters, one per framework, all building the same demo site from the sample content pack:

| Starter | Rendering | Deploy targets in its guide |
|---------|-----------|-----------------------------|
| Next.js (App Router) | SSG + ISR | Vercel, Netlify, Azure Static Web Apps, Docker |
| Astro | SSG, optional SSR | Netlify, Cloudflare Pages, Azure SWA, GitHub Pages |
| Nuxt | SSR / hybrid | Netlify, Vercel, Cloudflare, Docker |
| SvelteKit | SSR / prerender | Vercel, Netlify, Cloudflare, Docker |
| ASP.NET Core (Razor Pages) | SSR with output caching | Azure App Service, Azure Container Apps, Docker |

Every starter includes:
- Home/landing page, blog list and post pages, author pages, an FAQ page from a
  collection, and a contact page
- `<head>` rendered from the API's `seo` block: meta, Open Graph, X cards, JSON-LD
- Sitemap, robots.txt and RSS passthrough; redirects applied in middleware
- Draft preview mode (preview URLs, spec 016)
- Webhook-triggered rebuild/revalidation
- Dockerfile, `.env.example`, a README with a 5-minute quickstart, and a
  deploy guide per target
- Lighthouse budget in CI (performance, SEO and accessibility at 95 or above)

A `create-loomwork` CLI (`npx create-loomwork@latest`) scaffolds any starter, pointed at a local or hosted CMS.

### I. Sample content (spec 044)

A realistic **content pack** for a fictional business (working idea: a
specialty coffee roaster). It exercises every feature: landing page with
components, roughly 12 blog posts across categories and tags, 3 authors with
bios, an FAQ collection, a product collection, how-to guides, localized French
versions of key pages, full SEO and JSON-LD, and share images.

- Stored as a portable JSON pack with images; `pnpm seed:demo` imports it into any environment
- All text written for this project; images generated or CC0, with a credits file
- The same pack powers the starters, the marketing screenshots and the live demo

### J. Open source packaging (spec 045)

- `LICENSE` (MIT); `license` fields in every `package.json`; license headers optional
- Dependency license audit in CI (fail on GPL/AGPL/SSPL/BUSL/RSAL), per this
  repo's open-source-only rule. Known items to resolve:
  - **Redis**: images from 7.4 onward are not under an open source license; switch to **Valkey** (BSD-3) in Docker Compose (BullMQ supports it)
  - **Imageflow server**: verify its license and keep it optional
- Repo docs: `README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `GOVERNANCE.md`, issue and PR templates
- CI (GitHub Actions): lint, typecheck, unit and integration tests, starter builds, license audit
- Releases: semantic versioning; Docker images for API, worker and Admin UI on GHCR; npm and NuGet clients; changesets for changelogs
- **One-command local run**: `docker compose up`, which starts Postgres, Valkey, Azurite, API, worker and Admin UI, seeds the demo pack, and prints the login URL and a generated admin password
- Documentation site (built with the Astro starter): quickstart, concepts, our own **API reference** generated from OpenAPI (replacing the removed `docs/cms.md`), guides per starter and per cloud

### K. Cloud deployment options (spec 046)

| Target | Shape | Template |
|--------|-------|----------|
| Single VM / any Docker host | Compose with Caddy for HTTPS | `docker-compose.prod.yml` |
| Azure | Container Apps, PostgreSQL Flexible Server, Blob Storage, Azure Cache (or Valkey container) | Bicep + `azd` template |
| AWS | ECS Fargate, RDS PostgreSQL, S3, ElastiCache (Valkey) | Terraform module |
| Google Cloud | Cloud Run, Cloud SQL, GCS (S3 interop) | Terraform module |
| Platform hosts | Railway, Render, Fly.io | One-click deploy files |
| Kubernetes | Helm chart | `charts/` (post-launch) |

Each guide covers secrets, migrations on deploy, backups, and scaling the worker.

### L. Marketing package (spec 047)

Every piece is written for this product. Competitors are described by category, not by name.

- **Positioning and messaging**: one-liner, elevator pitch, three audiences
  (developers, agencies, content teams), key differentiators (open source MIT,
  multi-tenant with environments, SEO/AEO built in, runs anywhere), proof points
- **Brand**: done in `brand/` (Loomwork mark, palette, type, taglines, voice); still needed: favicon set, social cards, OG image template
- **Website**: landing page, features, starters gallery, docs and pricing ("free
  forever, MIT"), built with our own Astro starter on our own CMS
- **Launch content**: launch blog post, technical deep-dive posts (SEO/AEO,
  multi-tenancy, storage), README hero section
- **Social and community**: posts for X, LinkedIn, Reddit, Hacker News ("Show
  HN"), a Product Hunt kit, a dev.to article, and a 2-week launch calendar
- **Demo assets**: screenshot set (from the sample content), 90-second demo video
  script and storyboard, a live demo instance plan (resets nightly)
- **Press kit**: fact sheet, boilerplate, founder quote placeholder, logos
- **Email**: launch announcement and a short onboarding sequence

### M. Sample content for marketing (spec 048)

The sample content and marketing copy are created together: the demo site
content (I) plus the website, docs examples and launch posts (L) are drafted as
real content in the CMS itself, so the product markets itself with its own output.

---

## Phases and Order

| Phase | Specs | Outcome |
|-------|-------|---------|
| 1. Foundation | 041 storage (Azurite), 045 packaging basics (MIT, Valkey, license audit, one-command run) | Anyone can clone and run it locally, uploads included |
| 2. SEO core | 039 SEO + sharing, API `seo` block, Admin SEO tab, redirects, sitemaps | Sites can render complete head tags |
| 3. Structured data and AEO | 040 JSON-LD mappings, AEO features, llms.txt | Rich results and AI-ready content |
| 4. Content and clients | 044 sample content pack, 042 TypeScript and .NET clients | Realistic demo data; typed access |
| 5. Starters | 043 five starters + `create-loomwork` CLI | Deployable sample sites |
| 6. Cloud | 046 deploy templates and guides | Production paths for each cloud |
| 7. Launch | 047/048 brand, website, docs, marketing kit | Public launch |

Phases 1-3 are sequential. Phase 4 can start alongside phase 3. Starters (5)
depend on 2-4.

---

## Product Name and Brand (decided)

- **Name:** Loomwork (wordmark in lowercase: "loomwork")
- **Domain:** loomwork.link
- **Brand kit:** `brand/`. Weave mark (light and dark), app icon, palette
  (Ink, Night, Warp indigo, Weft saffron, Linen), Space Grotesk + Inter, taglines.
  Primary tagline: "Weave your content. Ship it anywhere."
- **Package names:** `@loomwork/client` (npm), `create-loomwork` (npm),
  `Loomwork.Client` (NuGet), `ghcr.io/<org>/loomwork-api`, `-worker`, `-admin`
- **Still to check:** trademark search (USPTO/EUIPO), npm scope `@loomwork`,
  NuGet ID and GitHub organization availability

## Open Questions

1. GitHub organization name (for the repo, GHCR images and the npm scope).
2. Live demo hosting: which cloud, and who owns the account and domain?
3. Should the marketing website live in this repo (`website/`) or its own repo?
4. Minimum supported versions: Node 20+, .NET 8 LTS, PostgreSQL 15+?

## Acceptance Criteria (roadmap level)

- [ ] Fresh clone to working CMS with sample content in one command, no cloud accounts
- [ ] All five starters build, pass Lighthouse SEO and accessibility at 95 or above, and render complete meta, Open Graph and JSON-LD tags
- [ ] Rich Results Test passes for posts, FAQ and how-to pages in the demo site
- [ ] License audit passes: all dependencies under OSI-approved permissive licenses (MIT, Apache-2.0, BSD, ISC)
- [ ] Deploy guide verified end to end for at least Docker host, Azure and AWS
- [ ] Marketing kit complete and reviewed; all copy original
