---
title: "Introducing Loomwork: an open-source headless CMS you run yourself"
description: "Loomwork is an open-source, self-hosted headless CMS with multi-tenant environments, editorial workflow and one-command local setup. Here's what it does today and how to try it."
author: "[[OWNER: author name]]"
date: "[[OWNER: launch date]]"
og_image: marketing/assets/png/og-1200x630.png
---

# Introducing Loomwork: an open-source headless CMS you run yourself

**In short:** Loomwork is a headless CMS you host yourself, released under the AGPL-3.0, with MIT-licensed clients and starters.
One install runs many organizations, each with isolated development, staging and production
environments. You edit content in a web admin and read it over a REST API from any
framework. `docker compose up` starts the whole thing on your machine. It's version 0.1:
the core is ready to try, and SEO metadata and starter sites are on the way.

---

## Why we built it

[[OWNER: two or three sentences in your own words: the moment you decided to build this.
Keep it personal and specific. Don't overclaim.]]

Teams that want structured content usually end up with one of three setups. A hosted
headless service is quick to start, but pricing grows with seats and environments, and the
content lives on someone else's servers. A traditional CMS can be self-hosted, but content
is tied to its own templates. Markdown files in Git are free and fast, but editors need Git,
and there are no roles, approvals or schedules.

We wanted the workflow of the first, the control of the second, and the simplicity of the
third. And we wanted it to handle many clients and proper environments from the start,
because that's how agencies and product teams actually work.

## What Loomwork does today

### Content you can model

- **Page types** with typed fields, components, repeaters and references, for landing
  pages, product pages and anything with a layout.
- **Collections** for simpler lists: FAQs, locations, team members.
- **Blog posts** with authors, categories and tags.
- A rich-text editor, typed fields (text, numbers, dates, dropdowns, media, references) and
  content in more than one locale.

### An editorial workflow

- **Version history** for every item, with retention you configure.
- **Scheduling**: publish or unpublish once, set recurring windows, or hold content under
  embargo, in any time zone.
- **Approval workflows** with as many stages as you need (say Draft, Editorial, Legal),
  assignments and email notifications.
- **Preview links** for drafts: public, login-required, or limited to a list of emails.
- **Bulk operations** to publish, unpublish or delete many items at once.

### Many clients, real environments

This is the part we care about most. One Loomwork install holds many **tenants**, which
are organizations or clients. Each tenant gets **Development**, **Staging** and **Production**
environments. Each environment is isolated: its own content, its own read and write API
keys, and its own role for each user. An editor can have full access in Staging and
read-only access in Production.

API keys are encrypted at rest and can be rotated with a primary and secondary key, so
sites keep working while you switch. Every change lands in an **audit log** with who,
what, where and when. Tenants can carry their own logo and colors in the admin, and super
admins get reports across all tenants.

### Delivery

- A REST API under `/v2/`, with pagination, reference expansion and draft preview.
- Writes return immediately and a background worker applies them.
- An interactive **OpenAPI 3.1 reference** served by the API at `/docs`.
- RSS, Atom and a blog sitemap.
- **Signed webhooks** on content events, with delivery history, so your site can rebuild
  or revalidate when content changes.
- Typed clients: `@loomwork-cms/client` for TypeScript (no dependencies; Node, browsers and edge
  runtimes) and `Loomwork.Client` for .NET 8 and later.

### Backups and moving content

Backups, exports and imports all use one format, the **Loomwork package**. Export a whole
environment, a selection, or a single item from its editor. Packages carry everything the
content depends on (types, authors, tags, media), and refer to content by slug, so they
import cleanly into any environment or any install. Imports have a dry-run preview, three
modes (merge, add only, replace) and run in a single transaction. Media is re-uploaded and
every URL is rewritten for the target.

### Storage that runs anywhere

Media goes to **Azure Blob Storage** or any **S3-compatible** service. Locally, the Azurite
emulator runs inside Docker Compose, so uploads work without a cloud account.

## Quick start

You need Docker with Compose v2.

```bash
git clone [[OWNER: public repo URL]] loomwork
cd loomwork
docker compose up
```

The first run builds the images and starts PostgreSQL, Valkey, Azurite, the API, the job
worker and the admin. It applies migrations and creates a super admin and a **Demo** tenant
with Development, Staging and Production environments. When it's ready, you'll see:

```
================================================================
  Loomwork is ready

  Admin UI:  http://localhost:3801
  Email:     admin@loomwork.local
  Password:  <generated>

  This password is shown once. Change it after signing in.
================================================================
```

Missed it? Run `docker compose logs bootstrap`.

1. Open **http://localhost:3801** and sign in.
2. Pick the **Demo** tenant and the **Development** environment.
3. Go to **Content → Posts** and write a post. Publish it.
4. Go to **Settings → API keys** and create a **read** key. Copy it: it's shown once.
5. Read your post from the API:

```bash
curl "http://localhost:3800/v2/posts/?auth_token=YOUR_READ_KEY"
```

Or from TypeScript:

```ts
import { createClient } from '@loomwork-cms/client';

const cms = createClient({
  baseUrl: 'http://localhost:3800',
  token: process.env.LOOMWORK_READ_TOKEN!,
});

const { data: posts } = await cms.posts.list({ pageSize: 10 });
console.log(posts.map((p) => p.title));
```

Browse the full API reference at **http://localhost:3800/docs**. To start over, run
`docker compose down -v` (this deletes all local data).

> **Local use only by default.** The compose file ships clearly labelled default secrets so
> it runs on a fresh clone. Before you expose it anywhere, set your own secrets in `.env`:
> the README lists them.

## What's next

We'd rather tell you what isn't done than have you find out. On the roadmap, in order:

1. **SEO, sharing and AEO in the content model** (in development). SEO fields with
   inheritance, Open Graph and X cards, schema.org JSON-LD, redirects, a sitemap index,
   robots.txt and `llms.txt`, all resolved by the API into a block your site drops into
   `<head>`. Non-production environments will default to `noindex`. The TypeScript and
   .NET clients can already render that block.
2. **Sample content** for realistic demo sites.
3. **Starter sites** for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core, plus a
   `create-loomwork-site` command.
4. **Deploy guides and templates** for a Docker host and the major clouds.

Loomwork is pre-1.0. Expect the API to change before 1.0, and expect every change to be
in the changelog.

## Get involved

- Star or watch the repository: [[OWNER: public repo URL]]
- Read `CONTRIBUTING.md` and pick up an issue labelled [[OWNER: label, e.g. "good first issue"]]
- Report security issues privately as described in `SECURITY.md`
- Tell us what you're building: [[OWNER: discussion forum / contact link]]

Loomwork is open source under the AGPL-3.0. Use it for your clients, your company or your side project; the clients
and starters are MIT, so your sites' code is yours. If you need other terms, a commercial license is available.

*Weave your content. Ship it anywhere.*
