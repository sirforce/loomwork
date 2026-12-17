# LinkedIn posts

Drafts only; nothing has been posted. Written in the founder's voice. Replace `[[LINK]]`
before posting; LinkedIn shows the link card from `og-1200x630.png`. For post 2, attach
`marketing/assets/png/square-1080x1080.png`.

## Post 1: launch

Today I'm releasing Loomwork, an open-source headless CMS, under the AGPL-3.0.

I built it for a situation I kept running into: several client sites, each needing a safe
place to review content before it goes live, and nowhere good to keep them all.

What Loomwork does today:

→ One install runs many organizations ("tenants")
→ Each gets development, staging and production environments, with separate content, API keys and roles
→ Editors get version history, scheduling, approval workflows and preview links
→ Developers get a REST API, an OpenAPI reference, and typed clients for TypeScript and .NET
→ One file format for backups, exports and imports
→ Media on Azure Blob or any S3-compatible storage
→ `docker compose up` runs the whole thing locally

What it doesn't do yet: it's version 0.1. SEO and structured data in the content model are
in development, and starter sites for five frameworks come after that.

If you run websites for clients, or your content team wants a real staging step, I'd value
your feedback.

[[LINK]]

#opensource #headlesscms #webdevelopment

## Post 2: for agencies (week 1)

A question for anyone who runs websites for clients: where does each client's content live?

For a lot of teams, the answer is "in a different CMS account per client, each with its own
login, its own pricing and no real staging."

In Loomwork, one install holds all of them. Each client is a tenant with its own
development, staging and production environments. Their editors can have full access in
staging and read-only access in production. Keys, branding and the audit log are separate
per client.

And when a page is ready, you export it from staging and import it into production, with a
dry run first.

It's open source (AGPL-3.0, with MIT clients and starters) and self-hosted. [[LINK]]

## Post 3: lessons from building it (week 2)

Three things I learned building an open-source CMS:

**1. Write the spec first.** Every Loomwork feature started as a numbered specification,
and was built test-first. [[OWNER: optional: add a real number, e.g. specs implemented or
tests passing, with the date you measured it.]]

**2. Make the local setup identical to production.** Uploads used to fail locally without a
cloud bucket. Now an emulator runs in Docker Compose, and the same storage code runs on your
laptop and in the cloud.

**3. Say what isn't done.** Loomwork is pre-1.0. The roadmap is in the repo, in order, and
the launch post says what's still in development.

[[OWNER: a closing line in your own words.]]

[[LINK]]
