# X posts

Drafts only. Nothing here has been posted. Replace `[[LINK]]` with the public repo or
loomwork.link once they're live. Attach `marketing/assets/png/og-1200x630.png` (or let the
link card show it) unless a post says otherwise. Each post is under 280 characters.

## Launch thread

**1/**
Today I'm open-sourcing Loomwork: a headless CMS you run yourself. Open source.

Many clients, each with real dev, staging and production environments. One install. One command to start.

🧵 What it does, and what it doesn't do yet ↓

**2/**
Start it:

git clone [[LINK]]
docker compose up

That runs PostgreSQL, Valkey, local blob storage, the API, a worker and the admin. It prints your sign-in and creates a Demo tenant with three environments, keys included.

**3/**
Content: page types with components and repeaters, collections for simple lists, blog posts with authors, categories and tags. Rich-text editor, typed fields, localization.

**4/**
Workflow: version history, scheduling in any time zone (including recurring windows and embargoes), multi-stage approvals, preview links for drafts, bulk publish.

**5/**
The part I care about most: environments that are actually separate.

Each environment has its own content, its own read/write keys and its own roles per user. A Staging key can't touch Production.

**6/**
Backups, exports and imports share one file format. Export a whole environment, a selection or one page, and import it anywhere, with a dry run first. Media is re-uploaded and URLs rewritten.

**7/**
Storage: Azure Blob or any S3-compatible service. Locally, an emulator runs in Docker, so uploads work on day one without a cloud account.

**8/**
Delivery: REST API with an OpenAPI reference at /docs, signed webhooks, RSS/Atom, and typed clients for TypeScript (no deps, runs on the edge) and .NET 8+.

**9/**
What's not done: it's v0.1. SEO, Open Graph and JSON-LD in the content model are in development. Starter sites for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core are next. Then deploy guides.

**10/**
If you run sites for clients, or want a staging step for content, I'd love you to try it and tell me what breaks.

[[LINK]]

## Standalone posts (10)

1. A headless CMS in one command:

   docker compose up

   Database, storage, API, worker and admin. Prints your sign-in. No cloud accounts. Loomwork is open source (AGPL-3.0; clients and starters MIT). [[LINK]]

2. Staging for content, not just code. Every Loomwork tenant gets dev, staging and production environments with separate content, keys and roles. [[LINK]]

3. Things I wanted from a CMS and built into Loomwork:
   • self-hosted, open source
   • many clients in one install
   • real environments
   • one backup/export format
   • uploads that work locally
   [[LINK]]

4. Promote one page from staging to production: open it, click Export, import into production with a dry run first. Dependencies and images come along; URLs get rewritten. That's Loomwork's package format. [[LINK]]

5. Rotating an API key shouldn't take a site down. Loomwork keys have a primary and a secondary: add the new one, move your sites, promote it. Unpromoted secondaries expire on their own.

6. `@loomwork-cms/client` is a typed TypeScript client with zero dependencies. Node, browsers, edge runtimes. Pages, posts, collections, feeds. [[LINK]]

7. Writing a .NET site? `Loomwork.Client` gives you typed access to pages, posts and collections, plus `AddLoomworkClient()` for ASP.NET Core DI.

8. Every change in Loomwork lands in an audit log: who, what, which tenant and environment, when, from where. Content bodies and secrets are never logged. Retention per tenant, 30 to 365 days.

9. Loomwork media storage: one setting.
   STORAGE_DRIVER=azure → Azure Blob (Azurite locally)
   STORAGE_DRIVER=s3 → any S3-compatible service
   Your laptop runs the same code path as production. [[LINK]]

10. Honest status: Loomwork is pre-1.0. The CMS core is done and tested. SEO/AEO metadata, starter sites and deploy guides are next, in that order. The roadmap is in the repo. [[LINK]]

## Replies to have ready

- **"How is it different from <hosted service>?"** You run it, it's open source, and environments are included. I'd rather not compare products; happy to answer what it does.
- **"GraphQL?"** REST only for now. Not ruled out after launch.
- **"Is it production-ready?"** It's v0.1. The core is tested; the API may change before 1.0. I'd run it for a real project only if you're comfortable pinning a version.
