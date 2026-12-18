# Loomwork messaging

Copy blocks ready to paste. Voice: plain, confident, practical (see `brand/README.md`).
The weaving metaphor belongs in headlines and taglines, not in explanations.

Anything marked **(coming)** describes work in development. Keep the marker, or leave the
block out, until the feature ships.

## Naming and style rules

- **Wordmark:** lowercase **loomwork**, set in Space Grotesk, only in the logo lockup and
  in images. Never "LoomWork", "LOOMWORK" or "Loom Work".
- **In prose:** "Loomwork", capitalized, like any product name. It starts sentences normally.
- **Domain:** loomwork.link (lowercase, no "www" in copy).
- **Packages:** `@loomwork-cms/client` (npm), `Loomwork.Client` (NuGet), `create-loomwork-site`
  (coming). Always in code formatting.
- **Product terms** (use consistently):
  - *tenant*: an organization or client in a Loomwork install. With non-technical readers,
    "client" or "organization" is fine; explain it once.
  - *environment*: Development, Staging, Production (capitalized as names, lowercase in
    general use: "each environment").
  - *page types*, *collections*, *blog posts*: the three kinds of content.
  - *Admin UI* in docs; "the admin" in marketing.
  - *Loomwork package*: the export/backup file format.
- **Say:** open source, AGPL-3.0 (server) and MIT (clients and starters), self-hosted, headless CMS, REST API.
- **Don't say:** "MIT licensed" about Loomwork as a whole (only the clients and starters are); "free forever" without "open source" beside it; "enterprise-grade"; "blazing
  fast"; "AI-powered"; "drop-in replacement"; "the best"; "killer". Never name another CMS
  or product, in copy, images, alt text or comments. Describe categories instead ("hosted
  headless CMS services", "traditional CMSs", "static-site Markdown setups").
- **Numbers:** only from `portfolio/project-brief.md` or measured by us, with the date.
  No user, star or download counts until they're real.
- **Status words:** "pre-1.0", "version 0.1", "in development", "coming". Don't use
  "beta" (there's no beta program) or "production-ready".
- Use the serial comma; sentence-case headings; en dash not needed (use "to" for ranges).

## Taglines (from the brand kit)

| Where | Line |
|---|---|
| Primary | Weave your content. Ship it anywhere. |
| Docs and README | Structured content, woven for every screen. |
| Open-source pitch | The open-source CMS that holds it all together. |
| Developer short | Model once. Deliver everywhere. |
| Social and swag | Every thread, every channel. |

## Headline and subhead options

| # | Headline | Subhead |
|---|---|---|
| 1 | Weave your content. Ship it anywhere. | Loomwork is an open-source headless CMS you run yourself. Many clients, real environments, one install. |
| 2 | The open-source CMS that holds it all together. | Pages, posts and collections for every client, each with development, staging and production. Open source. |
| 3 | Model once. Deliver everywhere. | Structured content in a clean admin, delivered over a REST API to any framework. |
| 4 | Your content, your servers. | A self-hosted headless CMS with environments, workflow and backups built in. Start with `docker compose up`. |
| 5 | Staging for content, not just code. | Every tenant gets isolated development, staging and production environments with their own keys. |
| 6 | One install. Every client. | Run all your clients' content from one Loomwork, with separate environments, roles and branding for each. |
| 7 | A headless CMS in one command. | `docker compose up` starts the database, storage, API, worker and admin, and prints your sign-in. |

## Feature blurbs

Short is about 10 words (cards, bullets). Medium is one or two sentences. Long is a paragraph.

### Multi-tenant environments

- **Short:** Many clients, each with development, staging and production.
- **Medium:** One install serves many organizations. Each gets development, staging and
  production environments with isolated content and separate API keys.
- **Long:** Loomwork is multi-tenant from the ground up. Each tenant (a client, a brand, a
  product) has its own development, staging and production environments. Every environment
  is isolated: its own content, its own read and write keys, and its own roles for each
  user, so an editor can work freely in staging and have read-only access to production.
  Keys are encrypted at rest, and each tenant can carry its own logo and colors in the admin.

### One-command local run

- **Short:** `docker compose up`. That's the whole install.
- **Medium:** One command starts PostgreSQL, Valkey, local blob storage, the API, the
  worker and the admin, then prints your sign-in. No cloud accounts needed.
- **Long:** Clone the repository and run `docker compose up`. Loomwork builds its images,
  applies migrations, creates a super admin with a generated password (printed once), and
  sets up a Demo tenant with Development, Staging and Production environments, each with
  working API keys. Every port is configurable, so it fits alongside whatever else you run.

### Content modeling and editing

- **Short:** Page types, collections and blog posts, edited in one admin.
- **Medium:** Model pages with typed fields, components and repeaters; keep simpler lists
  in collections; write blog posts with authors, categories and tags.
- **Long:** Loomwork has three kinds of content. Page types give you flexible schemas with
  components, repeaters and references. Collections hold simpler typed lists such as FAQs,
  locations or team members. Blog posts come with authors, categories and tags. Editors get
  a rich-text editor, typed fields for text, numbers, dates, dropdowns, media and references,
  and content in more than one locale.

### Editorial workflow

- **Short:** Versions, scheduling, approvals and preview links.
- **Medium:** Version history, scheduled publishing with time zones, multi-stage approvals
  and shareable draft previews, all built in.
- **Long:** Every change is versioned, with configurable retention. Schedule a one-time
  publish or unpublish, a recurring window or an embargo, in any time zone. Route content
  through approval stages such as Draft, Editorial and Legal, with assignments and email
  notifications. Share a draft through a preview link that's public, login-only or limited
  to a list of email addresses. Publish, unpublish or delete many items at once with bulk
  operations.

### REST API and clients

- **Short:** A REST API and typed clients for TypeScript and .NET.
- **Medium:** Read content with a per-environment read key, write with a write key. Typed
  clients for TypeScript and .NET, and an interactive OpenAPI reference.
- **Long:** Content is served under `/v2/` with pagination, reference expansion and draft
  preview. Writes are accepted immediately and applied by a background worker. The API
  publishes an OpenAPI 3.1 reference at `/docs`. `@loomwork-cms/client` is a dependency-free
  TypeScript client for Node, browsers and edge runtimes; `Loomwork.Client` does the same for
  .NET 8 and later, with ASP.NET Core dependency injection. RSS, Atom and a blog sitemap are
  built in, and signed webhooks tell your site when content changes.

### Backups, export and import

- **Short:** One package format for backup, export and import.
- **Medium:** Back up an environment, export a selection or a single item, and import it
  anywhere, with media and links carried across.
- **Long:** Loomwork packages are portable files that hold content and everything it
  depends on: page types, collections, authors, categories, tags and media. Export
  everything, a selection, or one item from its editor. Import with a dry-run preview and
  choose to merge, add only, or replace. Imports are transactional, media is re-uploaded to
  the target's storage, and every URL is rewritten. Stored backups can be downloaded,
  restored or deleted from the admin.

### Storage that runs anywhere

- **Short:** Azure Blob or any S3-compatible storage. Local emulator included.
- **Medium:** Media goes to Azure Blob or any S3-compatible service. Locally, an emulator
  runs in Docker, so uploads work on day one.
- **Long:** Media storage is pluggable. Set `STORAGE_DRIVER` to `azure` for Azure Blob
  Storage, or to `s3` for AWS S3, Cloudflare R2 or any other S3-compatible service. In local
  development, the Azurite emulator runs inside Docker Compose, so uploads work without a
  cloud account and your local setup behaves like production.

### Accountability and access

- **Short:** Roles per environment, key rotation and a full audit log.
- **Medium:** Owner, Admin, Editor and Viewer roles per environment, API key rotation
  without downtime, and an audit log of who did what.
- **Long:** Invite people by email and give them a role in each environment. Rotate API keys
  with a primary and secondary key, so sites keep working while you switch. The audit log
  records the actor, action, resource, environment and request details for every change,
  with retention you can set per tenant. Super admins get reporting across all tenants.

### SEO, sharing and AEO (coming)

- **Short:** Search and sharing metadata, built into the content model. (coming)
- **Medium:** SEO fields, Open Graph and X cards, schema.org JSON-LD, sitemaps, redirects and
  `llms.txt`, resolved by the API and ready for your `<head>`. (coming)
- **Long:** *In development (spec 039).* Every page, post and collection item will carry
  search, sharing and answer-engine metadata, with site and type defaults filling the gaps.
  The API will return a resolved `seo` block (title, description, canonical, robots, Open
  Graph, X card, hreflang alternates and JSON-LD) and serve robots.txt, `llms.txt`, a sitemap
  index and redirects per environment. Non-production environments will default to
  `noindex`. The TypeScript and .NET clients already turn that block into head tags.

### Starters (coming)

- **Short:** Starter sites for five frameworks. (coming)
- **Medium:** Deployable starter sites for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core,
  all built on the same sample content. (coming)

## Calls to action

| Context | Primary | Secondary |
|---|---|---|
| Website hero | Get started | Read the docs |
| Developer audience | Run it locally | View on GitHub |
| README / docs | `docker compose up` | API reference |
| Social posts | Try it in one command → [[LINK]] | Star the repo → [[LINK]] |
| Agencies | See how environments work | Read the multi-tenant guide |
| Email | Open the quick start | Reply with feedback |
| Pre-launch | Watch the repo | Get the launch email |

Avoid "Sign up" and "Start free trial": there's no account or trial.

## Boilerplate

**25 words**

> Loomwork is an open-source, self-hosted headless CMS, AGPL-3.0 licensed. One install runs many
> organizations, each with isolated development, staging and production environments.

**50 words**

> Loomwork is an open-source headless CMS you run yourself, released under the AGPL-3.0.
> Teams model pages, posts and collections, edit them in a web admin and deliver them over a
> REST API. One install serves many organizations, each with isolated development, staging
> and production environments. It starts locally with one command.

**100 words**

> Loomwork is an open-source, self-hosted headless CMS released under the AGPL-3.0. Teams
> model pages, blog posts and collections, edit them in a web admin with versioning,
> scheduling, approval workflows and preview links, and deliver them over a REST API to any
> website or app. One install serves many organizations, each with isolated development,
> staging and production environments, their own API keys and per-environment roles. Media
> storage works with Azure Blob or any S3-compatible service, and one package format handles
> backup, export and import. `docker compose up` runs the whole stack locally. Loomwork is
> pre-1.0 and developed in the open at loomwork.link.
