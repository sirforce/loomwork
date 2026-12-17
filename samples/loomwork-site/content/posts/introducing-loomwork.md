---
{
  "title": "Introducing Loomwork: a headless CMS you can run anywhere",
  "author": "loomwork-team",
  "categories": [
    "announcements"
  ],
  "tags": [
    "announcement",
    "open-source"
  ],
  "published_at": "2026-12-16T09:00:00.000Z",
  "summary": "Loomwork is an open-source, self-hosted headless CMS with multi-tenant environments and portable content. Here is what it does, how to try it, and what comes next.",
  "featured_image": "media:hero-light.webp",
  "featured_image_alt": "Illustration: a content model woven like cloth on a loom, its threads running out to a website, an app and an AI agent",
  "seo": {
    "title": "Introducing Loomwork: a headless CMS you can run anywhere",
    "description": "Loomwork is an open-source, self-hosted headless CMS with multi-tenant environments and portable content. Here is what it does and how to try it.",
    "og_image": "media:hero-light.webp",
    "og_image_alt": "Illustration: a content model woven on a loom",
    "schema_type": "BlogPosting"
  }
}
---
Loomwork is an open-source headless CMS. Editors manage content in a web interface; developers fetch it as JSON over a REST API and render it with whatever they like. It's open source (AGPL-3.0, with MIT clients and starters), it runs on your own infrastructure, and the whole stack starts with one command.

This post covers why we built it, what's in it today, and how to try it in about five minutes.

## Why another headless CMS

Hosted headless CMS services are convenient, but they make some trade-offs for you: content lives on someone else's servers, pricing tends to grow with seats, locales and API calls, and moving out usually means writing a migration script against a proprietary export.

Loomwork makes the opposite trade-offs:

- **You host it.** Any machine that runs Docker will do, and any cloud.
- **It's free.** Open source, with no feature held back. The clients and starters are MIT, so your sites' code is yours.
- **Your content is portable.** Every environment exports to one documented JSON format that imports anywhere, including another Loomwork installation.

## What's in it today

**Multi-tenant from the start.** One installation serves many organizations. Each tenant gets Development, Staging and Production environments, and each environment is a separate content space with its own read and write API keys. A key for Development can't read Production, and that isolation is covered by tests.

**A content model you control.** Page types and collections are schemas built from twelve field types, including references, components, component pickers and repeaters. Blog posts come built in, with authors, categories and tags.

**A plain REST API.** Lists paginate the same way everywhere. `levels` controls how deep references expand, `locale` picks a translation (falling back to the default), and `preview=1` returns drafts. Every API server documents itself with an interactive reference at `/docs` and an OpenAPI 3.1 document at `/openapi.json`.

**Clients for TypeScript and .NET.** The TypeScript client has no dependencies and runs in Node, browsers and edge runtimes. The .NET client plugs into ASP.NET Core dependency injection. Both include a helper that turns an item's SEO data into `<head>` tags.

**Storage that works locally.** Media goes to Azure Blob Storage or any S3-compatible service. Locally, Docker Compose runs Azurite, the open-source Azure Storage emulator, so uploads work on a fresh clone without a cloud account.

**Backups you can read.** Export a whole environment, a selection, or a single item, with or without media. Import with `merge`, `skip_existing` or `replace`, try it first with a dry run, and every media URL is rewritten for the target. Stored backups can be restored from the Admin UI.

**The operational details.** Version history with compare and restore, scheduled publishing with time zones and recurring windows, signed webhooks with retries and delivery history, key rotation with time-limited secondary keys, an audit log, and Prometheus metrics.

## Try it

You need Docker with Compose v2:

```bash
git clone https://github.com/sirforce/loomwork.git
cd loomwork
docker compose up
```

When it's ready, the output shows the Admin UI address (`http://localhost:3801`), the admin email and a generated password. Sign in, open **Settings → API Keys** in the Demo tenant's Development environment, copy the read key, and fetch something:

```bash
curl http://localhost:3800/v2/posts/ -H "Authorization: Bearer cms_read_..."
```

The [quick start](/docs/quick-start/) has the details, including how to run the API and Admin UI with Node.js for development.

## What we're working on

We'd rather tell you what isn't finished than have you find out:

- **SEO, sharing and structured data.** Every page, post and collection item will carry a resolved `seo` block (title, description, canonical URL, Open Graph, X card, hreflang alternates and schema.org JSON-LD), and the API will serve sitemaps, robots.txt with AI crawler controls, llms.txt and redirects per environment. This is being built now; the [SEO guide](/docs/seo/) describes the design.
- **Webhooks on every content change.** Every publish, update and delete is delivered to subscribed webhooks, signed and retried, with a delivery history.
- **Starter sites** for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core, all rendering the same sample site.
- **Deployment templates** for a single Docker host, Azure, AWS, Google Cloud and platform hosts. The [deployment overview](/docs/deploying/) describes the shape of a production setup today.
- **Admin UI screens** for schema editing, approval workflow, scheduling, version history and preview links. These work through the API first.
- **Published packages**: the clients on npm and NuGet, and container images.

## Get involved

Loomwork is built in the open. Star or watch the [repository](https://github.com/sirforce/loomwork), open an issue when something is unclear or broken, and read [the contributing guide](/community/) if you'd like to help. Every change starts with a test, and every dependency has to be permissively licensed, so the project stays easy to adopt and easy to trust.

We're looking forward to seeing what you weave with it.
