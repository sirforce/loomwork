# Hacker News: Show HN

Draft only; nothing has been posted. Read the current Show HN guidelines before posting:
the project must be something people can try, the submitter should be the maker, and
asking for upvotes is against the rules. Link straight to the repository (not a landing
page or signup), and post the first comment immediately.

## Title

Primary (under 80 characters):

> Show HN: Loomwork – open-source headless CMS with dev/staging/prod per tenant

Alternatives:

> Show HN: Loomwork – a self-hosted headless CMS you start with docker compose up
> Show HN: Loomwork – Open-source headless CMS for running many client sites

**URL:** [[OWNER: public GitHub repo URL]]

## First comment

Hi HN, I'm [[OWNER: name]], and I built Loomwork.

It's a headless CMS you host yourself, under the AGPL-3.0 (the clients and starters are MIT). You model pages, blog posts
and collections, edit them in a web admin, and read them over a REST API.

The reason it exists: I wanted one install that could hold content for several clients,
where each client has development, staging and production environments that are actually
separate. In Loomwork every environment is its own organization in the content API, and
every API key is registered to exactly one, so a staging key can't read production. Keys
are encrypted at rest and rotate with a primary/secondary pair. Users get roles per
environment.

Other pieces:

- `docker compose up` runs PostgreSQL, Valkey, Azurite (local blob storage), the API (Fastify),
  a worker (BullMQ) and the admin (Next.js). It prints a one-time admin password and creates
  a demo tenant.
- Backups, exports and imports use one JSON package format that refers to content by slug, so
  a page exported from staging imports into production or another install. Dry run, three
  modes, one transaction, media re-uploaded and URLs rewritten.
- Media on Azure Blob or any S3-compatible service.
- Version history, scheduling with time zones, multi-stage approvals, preview links,
  signed webhooks, RSS/Atom, an audit log, an OpenAPI reference.
- Typed clients for TypeScript (no dependencies) and .NET.

What isn't done: it's v0.1. SEO/Open Graph/JSON-LD and `llms.txt` as part of the content model
are in development (the design is in `specs/039`). Starter sites for five frameworks and
cloud deploy guides come after. REST only, no GraphQL, and no visual page builder.

Every feature started as a written spec, built test-first; the specs are in the repo if
you're curious how it was put together. [[OWNER: mention how you built it (including AI
tools, if you used them) in your own words. HN readers will ask.]]

I'd especially like feedback on the environment/isolation model and the package format.

## Prepared answers

- **Why not use an existing open-source CMS?** Answer about what you needed (multi-tenant +
  environments + headless + permissive license together), not about other products. Don't
  name them.
- **How does it scale?** Be honest: there are no benchmarks yet. [[OWNER: only cite numbers
  you've measured, with the date and setup.]]
- **Is there a hosted version?** No, and none planned for this roadmap.
- **Business model?** [[OWNER: your honest answer, e.g. "none; it's a personal project" or
  your plans.]]
- **Why Valkey?** Permissive license (BSD-3); BullMQ supports it.
