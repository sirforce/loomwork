---
{
  "title": "This site runs on Loomwork",
  "author": "loomwork-team",
  "categories": ["behind-the-scenes"],
  "tags": ["dogfooding", "sample-content"],
  "published_at": "2026-12-17T09:00:00.000Z",
  "summary": "The marketing pages and this blog now come from a Loomwork tenant, delivered through the same API and client the starters use. Here is how it's put together.",
  "featured_image": "media:diagram-architecture-light.webp",
  "featured_image_alt": "Diagram: the Loomwork API, worker and Admin UI with PostgreSQL, Valkey and object storage, serving sites and apps",
  "seo": {
    "title": "This site runs on Loomwork",
    "description": "loomwork.link is served from a Loomwork tenant through the TypeScript client, with an in-memory cache and signed revalidation webhooks.",
    "og_image": "media:diagram-architecture-light.webp",
    "og_image_alt": "Diagram of the Loomwork architecture",
    "schema_type": "BlogPosting"
  }
}
---
The pages you're reading come from Loomwork. The home page, features, pricing, demos, the framework quick starts and this blog live in a tenant called **Loomwork**, next to the demo tenants on the same installation. The website is an Astro server that reads them with `@loomwork-cms/client`, the same client the starters use.

## How it fits together

- **Content model.** Home and landing pages are built from sections: card grids, illustrated text, steps, code samples and lists that pull in a collection. Features, frameworks, demos and FAQs are collections. Quick starts are their own page type with a repeater of steps.
- **Rendering.** Pages render on the server and are cached in memory for five minutes. When an editor publishes, a signed webhook calls `/api/revalidate`, the cache is cleared and the next request renders fresh content.
- **When the CMS is down.** The site keeps serving the last good copy of every page. A fresh server that has never reached the CMS shows a clear error page instead of an empty one.
- **What stays in the repository.** The developer guide is Markdown next to the code, so it is versioned with it. The changelog and the roadmap are built from the repository too.

## Load it yourself

The site's content is a sample set like the demos: `samples/loomwork-site`. Download it from the [samples page](/samples/), import it into an environment, and point the website at that environment's read key:

```bash
LOOMWORK_API_URL=http://localhost:3800 LOOMWORK_READ_TOKEN=cms_read_... pnpm website:dev
```

It's a reasonable template for any product site: swap the text and images, keep the structure.
