# Deep dive 1: SEO and AEO built into the content model

> **Status: hold until spec 039 ships.** This describes the design in
> `specs/039-seo-sharing-structured-data.md`. The TypeScript and .NET clients already
> render the `seo` block; the API resolution, endpoints and Admin UI SEO tab are in
> development. Before publishing, check every endpoint and field name against the shipped
> code, replace the "will" phrasing with present tense only for what has shipped, and add
> real screenshots of the SEO tab.

**Audience:** developers who render sites from a headless CMS, and the SEO people who work with them.
**Length target:** 1,800 to 2,200 words.
**Angle:** metadata belongs with the content, and the CMS should resolve it so every front end gets the same answer.

## Outline

1. **The problem.** Every headless project rebuilds the same `<head>` logic: title
   templates, description fallbacks, canonical URLs, Open Graph images, JSON-LD. Each
   front end does it slightly differently, and staging sites get indexed by accident.
2. **The idea.** Store search, sharing and answer-engine fields with each item, versioned
   and localized like the content. Resolve them in the API with clear fallback rules.
3. **The `seo` group on every item.** Fields and what they're for.
4. **Inheritance.** Site defaults → type defaults → item. Title templates per type.
5. **The resolved block.** What the API returns; one function, tested exhaustively.
6. **Structured data.** JSON-LD per type, mapping fields to schema.org properties; FAQ and HowTo.
7. **AEO.** Answer summaries, `llms.txt`, Markdown endpoints, AI-crawler rules.
8. **Environments.** Non-production defaults to `noindex`; robots.txt per environment.
9. **Rendering it.** Five lines with the TypeScript or .NET client.
10. **What's next.** Audit report, share previews, generated share images.

## Draft

### Every headless project writes the same `<head>`

A headless CMS hands you content, and the front end decides everything else. That's the
point, until you notice that every project re-implements the same rules: if there's no SEO
title, use the page title with the site name; if there's no description, take the summary;
if there's no share image, use the hero image, then a default. Add canonical URLs,
alternate languages and a few JSON-LD objects, and you have a few hundred lines of logic
that every site gets slightly differently wrong.

Then someone deploys staging without a `noindex`, and search engines index it.

Loomwork treats this metadata as content. It's stored with each page, post and collection
item, versioned and localized with it, and resolved by the API, so every front end gets the
same answer.

### The `seo` group

Every item can carry an optional `seo` group. All of it is optional:

| Field | Purpose |
|---|---|
| `title`, `description` | The search result. Fall back through type templates and content fields. |
| `canonical_url` | Override when the item lives at more than one URL. |
| `noindex`, `nofollow` | Per item. |
| `og_title`, `og_description`, `og_image`, `og_image_alt`, `twitter_card` | Sharing. |
| `answer` | A 40 to 60 word direct answer, for answer engines and as a description fallback. |
| `faq`, `howto` | Structured blocks that produce `FAQPage` and `HowTo` JSON-LD. |
| `schema_type`, `json_ld_extra` | Override the type's schema.org type or add your own nodes. |
| `focus_keyword` | Used by the editor's checklist; never output. |

### Inheritance

Defaults live in three places:

- **Site settings**, per environment: site name, base URL, default share image, title
  separator, organization details, X handle.
- **Type settings**, on each page type and collection: URL pattern (`/blog/{slug}`), title
  template (`{title} | {site_name}`), schema.org type, field-to-property mapping, sitemap
  options, and which fields to use for description and image.
- **The item**, which overrides both.

An editor who fills in nothing still gets a correct title, description, canonical URL and
share image.

### One resolved block

Every delivery response includes a resolved `seo` block:

```json
"seo": {
  "title": "Cold brew at home | Example Roasters",
  "description": "A 12-hour recipe…",
  "canonical": "https://example.com/blog/cold-brew-at-home",
  "robots": "index,follow,max-image-preview:large",
  "open_graph": { "title": "…", "image": "…", "type": "article" },
  "twitter": { "card": "summary_large_image" },
  "alternates": [{ "hreflang": "fr", "href": "…" }],
  "json_ld": [{ "@context": "https://schema.org", "@type": "BlogPosting" }]
}
```

A single pure function produces it from the site, the type, the item and its locales. That
makes the rules easy to test and easy to explain: each field has one documented fallback
chain.

### Structured data

JSON-LD is built from the same content. Every item gets `WebSite`, `Organization` and a
`BreadcrumbList` built from its URL. The item's own node uses the type's schema.org type,
with properties mapped from its fields. A blog post becomes a `BlogPosting` with headline,
dates, image, publisher, and the author as a `Person` with their profile links. FAQ and
HowTo blocks add their own nodes.

### Answer engine optimization

Assistants and answer engines quote content that's easy to find, parse and attribute.
Loomwork will help with:

- an **answer summary** field, rendered near the top of a page;
- **`llms.txt` and `llms-full.txt`** generated per environment;
- a **Markdown view** of any page or post (`?format=md`);
- **author profiles** and `datePublished` / `dateModified` on every item;
- **AI-crawler rules** in robots.txt, set per environment in the admin.

### Environments and indexing

Site settings are per environment, and **non-production environments default to
`noindex`**, both in each item's robots value and in the generated robots.txt. Staging stays
out of search results unless you decide otherwise.

### Rendering it

With the TypeScript client:

```ts
import { createClient, renderHeadTags } from '@loomwork-cms/client';

const cms = createClient({ baseUrl: process.env.LOOMWORK_API_URL!, token: process.env.LOOMWORK_READ_TOKEN! });
const post = await cms.posts.get('cold-brew-at-home');
const head = renderHeadTags(post.seo!); // meta, link and JSON-LD tags; JSON-LD safely escaped
```

With .NET: `@Html.Raw(Loomwork.Client.HeadTags.Render(Model.Post.Seo))`.

The client escapes JSON-LD so that content can't break out of the script element.

### What's next

[[OWNER: update when shipped: SEO audit report, share previews in the editor, generated share
images, redirects manager.]]
