---
title: "Run a multi-client headless CMS on your laptop in one command"
published: false
description: "A hands-on tour of Loomwork, an open-source headless CMS: environments, the REST API, a TypeScript client and moving content between environments."
tags: opensource, cms, typescript, docker
cover_image: "[[OWNER: hosted URL of marketing/assets/png/og-1200x630.png]]"
canonical_url: "[[OWNER: launch blog post URL, if cross-posting]]"
---

> Draft. `published: false` keeps it as a draft on dev.to. If this is a cross-post of the
> launch blog, set `canonical_url` to the original.

I've been building **Loomwork**, an open-source headless CMS (AGPL-3.0, with MIT clients). Rather than
list features, this post walks through the thing I use it for most: running content for
more than one site, with a staging step that's actually separate from production.

You'll need Docker with Compose v2 and about ten minutes.

## 1. Start it

```bash
git clone [[OWNER: public repo URL]] loomwork
cd loomwork
docker compose up
```

The first run builds images, then starts:

| Service | What it's for |
|---|---|
| PostgreSQL × 2 | Content, and the admin's users, tenants and keys |
| Valkey | Job queue for writes, webhooks and scheduled work |
| Azurite | Local blob storage, so uploads work without a cloud account |
| API | Fastify REST API on `:3800`, with an OpenAPI reference at `/docs` |
| Worker | Applies writes and sends webhooks |
| Admin | Next.js admin on `:3801` |

When it's ready, the `bootstrap` service prints your admin email and a generated password
(once). It also creates a **Demo** tenant with **Development**, **Staging** and
**Production** environments, each registered with the API and ready for keys.

Ports clash with something you already run? Put `API_PORT=4800` and `ADMIN_PORT=4801` in a
`.env` file. Every host port can be changed.

## 2. Look at the environments

Sign in at `http://localhost:3801` and open **Settings → Environments**. Each environment
has its own content and its own API keys. Under the hood, each one is a separate
organization in the content API, and each key is registered to exactly one, so a
Development key can't read Staging.

People get a role per environment (Owner, Admin, Editor or Viewer). That's how you let a
client's editor work freely in Staging but only view Production.

## 3. Write something

Switch to **Development** and go to **Content → Posts**. Write a short post and publish it.
While you're there, notice the version history and scheduling options. Then go to
**Settings → API keys**, create a **read** key and copy it; it's only shown once.

## 4. Read it from the API

```bash
export LOOMWORK_READ_TOKEN=cms_read_...
curl "http://localhost:3800/v2/posts/?auth_token=$LOOMWORK_READ_TOKEN"
```

Or with the TypeScript client, which has no dependencies and runs in Node, browsers and
edge runtimes:

```ts
import { createClient } from '@loomwork-cms/client';

const cms = createClient({
  baseUrl: 'http://localhost:3800',
  token: process.env.LOOMWORK_READ_TOKEN!,
});

const { data } = await cms.posts.list({ pageSize: 5 });
for (const post of data) console.log(post.slug, post.title);

const missing = await cms.posts.getOrNull('does-not-exist'); // null, not an exception
```

[[OWNER: confirm how readers get `@loomwork-cms/client` at launch: npm publish, or a workspace
path. Adjust this step accordingly.]]

## 5. Move it to Staging

Open the post in Development and click **Export**. You get a Loomwork package: a JSON file
with the post and everything it depends on (author, categories, tags, images).

Switch to **Staging**, open **Settings → Backups & transfer** and import the file. Run it
as a **dry run** first: you'll see what would be created or updated, and nothing is
written. Then import it for real with **merge**.

Packages refer to content by slug, not database ID, which is why this works across
environments, and across installs. Images are re-uploaded to the target's storage and
their URLs are rewritten.

## 6. Clean up

```bash
docker compose down      # stop, keep data
docker compose down -v   # stop and delete all local data
```

## What's not there yet

Loomwork is version 0.1. SEO, Open Graph and schema.org data as part of the content model
are in development; the TypeScript client already has `renderHeadTags()` ready for the
API's `seo` block. Starter sites for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core are
next, then deploy guides.

If you try it, I'd like to know what broke, what was confusing, and what you'd need
before using it for a real project. The repo is at [[OWNER: public repo URL]].
