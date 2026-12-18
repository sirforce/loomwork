# Loomwork press kit

Everything a writer, podcaster or community lead needs to describe Loomwork accurately.
Facts as of 16 December 2026; re-check before sending.

## Fact sheet

| | |
|---|---|
| **Name** | Loomwork (wordmark: lowercase "loomwork") |
| **What it is** | An open-source, self-hosted headless content management system |
| **License** | AGPL-3.0 (server); MIT (clients, starters, samples); commercial license available |
| **Status** | Pre-1.0 (version 0.1.0). No tagged releases yet. |
| **Launch date** | [[OWNER: date]] |
| **Website** | loomwork.link [[OWNER: confirm live before sending]] |
| **Source code** | [[OWNER: public GitHub repo URL; the repository is private until launch]] |
| **Made by** | [[OWNER: name / organization]] |
| **Based in** | [[OWNER: location, if you want to share it]] |
| **Price** | Free and open source. No hosted service or paid tier. |

### What it does

- Content modeling: page types (with components, repeaters and references), collections
  and blog posts; rich-text editing; localization
- Editorial workflow: version history, scheduling with time zones, multi-stage approvals,
  preview links for drafts, bulk operations
- Multi-tenant: one install serves many organizations, each with isolated development,
  staging and production environments, separate API keys and per-environment roles
- Delivery: REST API with an OpenAPI 3.1 reference, signed webhooks, RSS and Atom feeds,
  typed clients for TypeScript and .NET
- Operations: one package format for full, selective and per-item backup, export and
  import; pluggable media storage (Azure Blob or S3-compatible); audit log; API key rotation
- Local setup: `docker compose up` runs the full stack with no cloud accounts

### In development (not yet available)

- SEO, Open Graph, X cards, schema.org JSON-LD, redirects, sitemaps, robots.txt and
  `llms.txt` as part of the content model
- Starter sites for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core
- Deploy guides and templates for a Docker host and major clouds
- Documentation website and a public demo instance

### Technology

| Part | Built with |
|---|---|
| Content API | Node.js 20+, TypeScript, Fastify, PostgreSQL 15+ (Prisma), BullMQ on Valkey |
| Admin UI | Next.js (App Router), React, shadcn/ui, Tailwind CSS, BetterAuth |
| Storage | Azure Blob Storage (Azurite emulator locally) or any S3-compatible service |
| Clients | `@loomwork-cms/client` (TypeScript), `Loomwork.Client` (.NET 8+) |
| Packaging | Docker images and Docker Compose |

All dependencies are open source under permissive licenses, checked by a license audit in CI.

### Numbers we can stand behind

| Measure | Value | Measured |
|---|---|---|
| Automated tests passing | 1,016 (738 API, 278 Admin UI) | 16 Dec 2026, commit `72e7eb9` (`portfolio/project-brief.md`) |
| Test files / test cases in source | 85 files / about 1,141 cases (counted by pattern) | 16 Dec 2026, commit `f067150` |

[[OWNER: re-run the test suites and refresh these numbers just before launch. Add nothing
else (stars, users, downloads) until it's real.]]

## Boilerplate

**25 words.** Loomwork is an open-source, self-hosted headless CMS, AGPL-3.0 licensed. One
install runs many organizations, each with isolated development, staging and production
environments.

**50 words.** Loomwork is an open-source headless CMS you run yourself, released under the
AGPL-3.0 license, with MIT clients and starters. Teams model pages, posts and collections, edit them in a web admin and deliver
them over a REST API. One install serves many organizations, each with isolated
development, staging and production environments. It starts locally with one command.

**100 words.** See `messaging.md` → Boilerplate.

## Founder quote

> **[[OWNER: QUOTE PLACEHOLDER. Write this yourself, in your own words. Suggested topic:
> why you built Loomwork, or who you built it for. Two or three sentences. Do not publish
> this kit until this is replaced.]]**
>
> — [[OWNER: name, title]]

## Logos and images

Use the files in [`brand/`](../brand/); don't redraw or recolor the mark.

| Need | File |
|---|---|
| Mark on light backgrounds | `brand/logo/mark-light.svg` |
| Mark on dark backgrounds | `brand/logo/mark-dark.svg` |
| App icon / avatar | `brand/logo/app-icon.svg` |
| Social card (1200×630) | `marketing/assets/png/og-1200x630.png` |
| Square (1080×1080) | `marketing/assets/png/square-1080x1080.png` |
| Wide banner (1500×500) | `marketing/assets/png/x-header-1500x500.png` |
| Screenshots | [[OWNER: link to a screenshot set re-captured after the rebrand]] |

Usage rules (from `brand/README.md`): the lockup is the mark followed by "loomwork" in
lowercase Space Grotesk; keep clear space of at least a fifth of the mark's size; don't
rotate, skew, recolor or add effects. Colors: Ink `#15172B`, Night `#14162B`, Warp indigo
`#3B4CCA`, Weft saffron `#E8A33D`, Linen `#F6F4EF`.

## Contact

[[OWNER: press contact name and email, e.g. press@loomwork.link once the domain has mail]]
