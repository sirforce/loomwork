# Loomwork positioning

Status of this document: draft for launch. Facts checked against the repository on
16 December 2026 (branch `feat/loomwork-foundation`, commit `f067150`). Re-check the
"Status" column before publishing anything built on it.

## One-liner

**Loomwork is an open-source, self-hosted headless CMS that runs many clients and their
development, staging and production environments from one install.**

Short form (under 80 characters): *The open-source headless CMS you run yourself.*

## Elevator pitch

### 30 seconds

Loomwork is a headless CMS you run yourself, open source under the AGPL-3.0. Your team models pages, blog
posts and collections, edits them in a web admin, and delivers them over a REST API to
any site or app. One install holds many organizations, and each one gets its own
development, staging and production environments with separate keys and separate content.
`docker compose up` gives you the whole thing on your laptop in one command, with no cloud
account. When you're ready, you move content between environments or servers with one
backup and export format.

### 2 minutes

Most teams that want structured content end up choosing between two things they don't
love. A hosted headless service is easy to start with, but it charges per seat and per
environment, and your content lives on someone else's servers. A traditional CMS you host
yourself gives you control, but it ties your content to its own templates and front end.

Loomwork is a third option: a headless CMS that you run yourself, open source under the AGPL-3.0.

You model your content as page types, collections and blog posts. Editors work in a web
admin with a rich-text editor, version history, scheduling, multi-stage approval workflows
and shareable preview links. Developers read it over a REST API with per-environment read
and write keys, from any framework. There are typed client libraries for TypeScript and
.NET.

The part that sets it apart is how it's organized. One Loomwork install serves many
organizations, which we call tenants. Each tenant has development, staging and production
environments, and each environment is isolated: its own content, its own API keys, its own
roles for each user. That suits an agency running sites for many clients, or a product team
that wants a real staging step for content and not only for code.

Getting started is one command. `docker compose up` starts PostgreSQL, Valkey, local blob
storage, the API, a background worker and the admin, then prints your sign-in details and
creates a Demo tenant with all three environments ready to use. Media storage is pluggable:
Azure Blob or any S3-compatible service in the cloud, and a local emulator on your laptop.
Backups, exports and imports all use one package format, so the same file can restore an
environment, copy a few pages from staging to production, or move a whole site to a new server.

It's pre-1.0 and we're open about what's still being built: SEO, social sharing and
answer-engine metadata as part of the content model, starter sites for popular
frameworks, and deploy guides for the major clouds. The core is there today, and it's
tested.

## Audiences

### 1. Developers

| | |
|---|---|
| **Who** | Full-stack and front-end developers building sites and apps on a modern framework; small product teams |
| **Their problems** | They want structured content without being locked into a vendor's pricing, limits or data location. They want a local copy of the CMS that behaves like production. They don't want to write `<head>` tags and sitemaps by hand for every project. |
| **How Loomwork answers** | Open source (AGPL-3.0) and self-hosted, so the code and the data are theirs; clients and starters are MIT, so their sites stay theirs. `docker compose up` gives a full local stack with no cloud accounts. A REST API with read and write keys per environment, an OpenAPI 3.1 reference served at `/docs`, and typed clients for TypeScript (`@loomwork-cms/client`, no dependencies, Node, browser and edge) and .NET (`Loomwork.Client`, .NET 8+). Both clients already render an item's SEO block into head tags; the API side of that block is in development (spec 039). |

### 2. Agencies and studios

| | |
|---|---|
| **Who** | Agencies, freelancers and studios that build and run sites for several clients |
| **Their problems** | One CMS account per client becomes expensive and scattered. Clients need a safe place to review changes before they go live. Moving a site between servers or handing it over is painful. Access has to be limited per client and per environment, and someone always asks "who changed this?" |
| **How Loomwork answers** | One install, many tenants. Each tenant has development, staging and production environments with isolated content and keys. Users get roles per environment (Owner, Admin, Editor, Viewer). Each tenant has its own branding in the admin. Full, selective and per-item export, backup and restore in one package format. An audit log records who did what, where and when. A super-admin area reports across all tenants. |

### 3. Content teams

| | |
|---|---|
| **Who** | Editors, marketers and content leads working inside a site someone else built |
| **Their problems** | They need to stage, review and schedule content without asking a developer. They need sign-off from other people (editorial, legal) before publishing. They're worried about breaking the live site. |
| **How Loomwork answers** | A web admin with a rich-text editor and typed fields. Version history. Scheduling with time zones, including recurring windows and embargoes. Multi-stage approval workflows with assignments and email notifications. Preview links for drafts with public, login-required or email-allowlist access. A staging environment that's actually separate from production. SEO and share previews in the editor are coming with spec 039. |

## Differentiators

1. **Open source, AGPL-3.0.** No seat or environment pricing, no license key. The clients and
   starters are MIT, so the sites built on Loomwork can be closed source; a commercial license
   covers anyone who can't use the AGPL. Dependencies are audited in CI so they stay permissively licensed.
2. **Multi-tenant with real environments.** Many organizations in one install, each with
   development, staging and production environments, isolated content, separate keys and
   per-environment roles.
3. **Runs anywhere.** One command locally with no cloud accounts. Media goes to Azure Blob
   or any S3-compatible service; a local emulator in development. Standard containers,
   PostgreSQL and Valkey.
4. **One package format for backup, export and import.** Full, selective or per-item, with
   dependencies, media and URL rewriting, dry runs and transactional imports.
5. **Search and sharing in the content model (in development).** SEO fields with
   inheritance, Open Graph and X cards, schema.org JSON-LD, redirects, sitemaps,
   robots.txt and `llms.txt`, resolved by the API and ready to drop into `<head>`.
   Describe this as "coming" until spec 039 ships.

## Proof points (verifiable today)

Use only these, and re-measure before launch. Each can be checked in the repository.

| Claim | Where to verify |
|---|---|
| AGPL-3.0 server, MIT clients and starters | `LICENSE`, `LICENSING.md`; `license` field in every `package.json` |
| One-command local run | `docker-compose.yml`; README "Quick start" |
| Demo tenant with three provisioned environments on first run | `bootstrap` service; `pnpm --filter admin bootstrap` |
| Per-environment content isolation | Spec 049 (`specs/implemented/049-environment-provisioning.md`); CHANGELOG |
| Keys sealed at rest with AES-256-GCM | Spec 049; CHANGELOG |
| Azure Blob and S3-compatible storage; Azurite locally | Spec 041; `api/src/shared/storage/` |
| Full, selective and per-item export, backup and restore | Spec 050; Admin UI → Settings → Backups & transfer |
| Version history, scheduling, workflow, preview links, bulk operations, localization, webhooks, feeds, key rotation, audit log | `specs/implemented/013`-`018`, `008`, `009`, `012`, `027`, `034` |
| OpenAPI 3.1 reference at `/docs` | Spec 033 |
| TypeScript and .NET clients | `packages/client/`, `packages/dotnet/` |
| License audit in CI | `scripts/license-audit.mjs`; `.github/workflows` |
| Test suite | 1,016 tests run and passed on 16 Dec 2026 (738 API, 278 Admin UI) at commit `72e7eb9`, per `portfolio/project-brief.md`. At commit `f067150` (16 Dec 2026) the source has 85 test files and about 1,141 test cases counted by pattern (measured for this kit). Re-run before quoting. |

Not proof points: stars, downloads, users, customers, performance numbers. We have none
yet. Don't imply otherwise.

## Objections and honest answers

**"It's pre-1.0. Can I trust it?"**
It's version 0.1 and we say so. The core (content API, admin, environments, workflow,
backups) is implemented against written specs, with tests for each one. Expect the API to
change before 1.0; we'll record every change in the changelog. If you need a frozen API
today, wait for 1.0 or pin a version.

**"You host it. That's work I don't want."**
True: self-hosting means you run PostgreSQL, Valkey, the API, a worker and the admin.
Locally that's one command. For production you'll need a container host and a managed
PostgreSQL, the same as most web apps. Deploy guides for a Docker host and the major clouds
are being written. There's no hosted Loomwork service, and none is planned for this
roadmap.

**"Is SEO really built in?"**
Not yet. The design is written (spec 039) and the TypeScript and .NET clients can already
render the `seo` block. The API and editor side are in development. Until they ship, say
"coming" and don't show screenshots of it.

**"Are there starters for my framework?"**
Not yet. Starters for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core are planned (spec
043). Today you use the REST API or the TypeScript and .NET clients directly.

**"Why REST and not GraphQL?"**
REST keeps the API simple to cache and to call from anywhere. GraphQL isn't on the current
roadmap; we'll revisit it after launch if people ask for it.

**"Is there a visual page builder?"**
No. Loomwork is for structured content. Pages have typed fields, components and repeaters;
layout belongs to your front end.

**"Who's behind it? Will it be maintained?"**
[[OWNER: who maintains Loomwork, how decisions are made, and what you're committing to
(e.g. response times for security reports). Link GOVERNANCE.md once it exists.]]

**"Why another CMS?"**
Because the combination is rare: self-hosted, permissively licensed, headless, and built
for many clients and real environments from the start.

## Competitive framing (by category only)

Never name another CMS or product. Describe categories, and talk about what Loomwork does.

| Category | What people like about it | Where it falls short for our audiences | How we frame Loomwork |
|---|---|---|---|
| **Hosted headless CMS services** | Nothing to run; polished editing; API from day one | Pricing per seat, environment or API call; content on the vendor's servers; staging environments often a paid extra; leaving means migrating | "The same workflow (structured content, an editing UI, an API for any front end) as software you run yourself, with environments included." |
| **Traditional CMSs** | Familiar; huge ecosystems; self-hostable | Content tied to the CMS's own templates and rendering; multi-site and staging bolted on; harder to feed apps and other channels | "Headless from the start: content is delivered over an API to any front end, so the site and the CMS can change independently." |
| **Static-site Markdown setups** (content in Git) | Free; fast; versioned with the code | Editors need Git; no roles, scheduling, approvals or previews; one repo per site | "Keep your static site. Loomwork gives non-developers an editor, roles, workflow and scheduling, and your build reads the API." |

Phrases to avoid: "X killer", "replacement for <product>", "better than <product>",
"enterprise-grade", "blazing fast", "AI-powered".
