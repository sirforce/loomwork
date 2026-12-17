# 039 - SEO, Social Sharing, Structured Data and AEO

Part of the [open source launch roadmap](../038-open-source-launch-roadmap.md), phases 2-3
(roadmap sections A-E). Builds on spec 050's package format (additive changes only).

## Goal

Every page, post and collection item can carry search, sharing and answer-engine
metadata. Site-wide and per-type defaults fill the gaps. The API returns a resolved
`seo` block that a website drops into `<head>` with no CMS knowledge, and
serves robots.txt, llms.txt, sitemaps and redirects.

## Data model

### Per item, per locale: `seo` on versions

New nullable JSON column `seo` on `PageVersion`, `PostVersion` and
`CollectionItemVersion`. It is localized and versioned with the content. All keys are optional:

```jsonc
{
  "title": "Cold brew at home",            // <title>; falls back to the type's title template
  "description": "A 12-hour recipe…",      // meta description; falls back to summary / answer
  "canonical_url": null,                   // override; default is the item's public URL
  "noindex": false, "nofollow": false,
  "focus_keyword": "cold brew",            // editor checklist only, never output
  "og_title": null, "og_description": null,
  "og_image": "https://…/cold-brew.jpg",   // falls back to a featured/hero image, then the site default
  "og_image_alt": "Glass of cold brew",
  "twitter_card": "summary_large_image",   // or "summary"
  "answer": "Cold brew is coffee steeped…",// AEO answer summary, 40-60 words
  "faq": [{ "question": "…", "answer": "…" }],   // emits FAQPage
  "howto": { "name": "…", "total_time": "PT12H", "steps": [{ "name": "…", "text": "…", "image": null }] }, // emits HowTo
  "schema_type": null,                     // override the type's schema.org type
  "json_ld_extra": null                    // extra JSON-LD object(s), output as given
}
```

Posts keep their existing `seoTitle` and `seoDescription` columns. The API treats them as
`seo.title` and `seo.description` when `seo` doesn't set those keys.

### Per type: `schema.seo` on page types and collections

Inside the existing `schema` JSON of `PageType` and `Collection` (no migration needed):

```jsonc
"seo": {
  "url_pattern": "/{slug}",                // "/blog/{slug}", "/menu/{fields.slug}", "/" for a home page
  "title_template": "{title} | {site_name}",
  "schema_type": "WebPage",                // Article, BlogPosting, Product, Event, LocalBusiness, Recipe, Person, ...
  "json_ld_map": { "headline": "fields.headline", "image": "fields.hero_image", "startDate": "fields.starts_at" },
  "og_type": "website",                    // or "article"
  "sitemap": { "include": true, "changefreq": "weekly", "priority": 0.7 },
  "description_field": "fields.summary",   // where to take a description from when seo.description is empty
  "image_field": "fields.hero_image"
}
```

Posts use a built-in type config: `url_pattern` `/blog/{slug}`, `BlogPosting`, `og_type` `article`. It is overridable in site settings.

### Per environment: site settings in `Organization.settings.site`

```jsonc
"site": {
  "name": "Ember & Oak Coffee", "base_url": "https://emberandoak.example",
  "default_locale": "en", "title_separator": " | ",
  "default_og_image": "https://…/og-default.jpg", "twitter_site": "@emberandoak",
  "organization": { "name": "Ember & Oak Coffee", "logo": "https://…/logo.png", "same_as": ["https://instagram.com/…"],
                    "type": "Organization" },            // or LocalBusiness/Restaurant with address, geo, opening_hours
  "noindex": false,                                      // whole environment (defaults true for non-production)
  "ai_crawlers": { "GPTBot": "allow", "ClaudeBot": "allow", "PerplexityBot": "allow", "Google-Extended": "allow", "CCBot": "disallow" },
  "llms": { "summary": "Ember & Oak roasts…", "include_types": ["pages", "posts"] },
  "posts": { "url_pattern": "/blog/{slug}" }
}
```

### Redirects: new model `Redirect`

`id, organizationId, from (path or pattern with * wildcard), to, status (301|302|307|308|410), isActive, hits, createdAt, updatedAt`,
unique `(organizationId, from)`. Changing the slug of a published page or post creates a
301 from the old path to the new one, built from the type's `url_pattern`. It also updates any redirect
that pointed at the old path, so redirects never chain.

## Resolution rules (`resolveSeo`)

Pure function: `(site, typeConfig, item, version, locale, alternates) → seo block`, unit-tested exhaustively.

- **url** = `site.base_url` + `url_pattern` with `{slug}`, `{locale}` and `{fields.x}` substituted. A non-default locale gets a `/{locale}` prefix.
- **title** = `seo.title` → `title_template` filled from the item → item title.
- **description** = `seo.description` → `description_field` → post summary → `seo.answer` → first 160 characters of the text, with HTML stripped and the cut made at a word boundary.
- **canonical** = `seo.canonical_url` → url.
- **robots** = `noindex`/`nofollow` from the item OR `site.noindex`; always adds `max-image-preview:large`.
- **open_graph** = title, description, url, type, image (`og_image` → `image_field` → featured image → `default_og_image`), image alt, site_name, locale.
- **twitter** = card (`summary_large_image` when there's an image), site, title, description, image.
- **alternates** = an hreflang list from the item's locales (plus `x-default`).
- **json_ld** = a list:
  - `WebSite` (with `SearchAction` when search is enabled) and `Organization` (or the site's organization type) on every item;
  - `BreadcrumbList` built from the url path;
  - the item's main node, of the type's `schema_type` (or the item's `seo.schema_type`), with properties from `json_ld_map` plus built-in defaults: BlogPosting gets headline, datePublished, dateModified, author (a `Person` with `sameAs` links from author socials), image and publisher;
  - `FAQPage` when `seo.faq` exists, `HowTo` when `seo.howto` exists;
  - `seo.json_ld_extra` appended as given.

## API

- Delivery responses (pages, posts and collection items, both single and list) gain `seo` (the resolved block) and `seo_fields` (the raw item values, for editing). Behind `?seo=0` they're omitted, for lean list responses.
- `GET /v2/seo/site/`: public site settings (secrets never stored here).
- `GET /v2/seo/robots.txt`: generated from `site.noindex`, the AI crawler rules and the sitemap URL.
- `GET /v2/seo/llms.txt` and `GET /v2/seo/llms-full.txt`: summary, links to key pages, and the full Markdown corpus.
- `GET /v2/seo/sitemap.xml`: a sitemap index. `GET /v2/seo/sitemaps/{pages|posts|<collection-key>}.xml` are children with `lastmod`, `hreflang` alternates and image entries. The existing `/v2/feeds/sitemap/` keeps working.
- `GET /v2/seo/redirects/`: active redirects for sites to apply in middleware or at the edge. `/v2/admin/redirects/` has CRUD.
- `GET /v2/{pages/<type>/<slug>|posts/<slug>}/?format=md`: the item as clean Markdown (for llms-full and for agents).
- `GET|PUT /v2/admin/seo/site/`: edit site settings.
- `GET /v2/admin/seo/audit/`: findings across the environment (missing or duplicate titles and descriptions, titles over 60 or descriptions over 160 characters, missing alt text, missing OG image, noindex in production, broken internal links, orphan pages), each with item references.
- Writes accept `seo` on create and update (pages, posts, collection items), validated with Zod (lengths per CLAUDE.md, `faq` up to 50 entries, URLs valid).

## Package format (spec 050): additive

- `pages[].versions[].seo`, `posts[].versions[].seo`, `collection_items[].versions[].seo`: the raw `seo` object.
- `site`: the site settings (optional; imported with a merge, and never overwriting `base_url` unless the target has none).
- `redirects`: `[{ from, to, status }]`.
- URL rewriting on import also covers `seo` (og_image and so on).

## Admin UI

- **SEO tab** in the page, post and collection item editors:
  - fields for everything above;
  - live **search result preview** (desktop and mobile) with character counters;
  - **share previews** (Facebook/LinkedIn, X, Slack);
  - a **checklist** (title length, description length, focus keyword in title, description and first paragraph, image alt text, an answer summary present);
  - FAQ and How-to editors;
  - "Generate from content" buttons, which fill in description and answer from the text.
- **Settings → SEO**: site settings, organization details, AI crawler toggles, llms.txt summary, and a preview of robots.txt and llms.txt.
- **Settings → Redirects**: list, search, add, edit, delete, and hit counts.
- **SEO audit** page: findings grouped by severity, each linking to the editor.
- Page type and collection schema editing gains the `seo` block (url pattern, schema type, JSON-LD mapping). If there is no schema editor yet, these are set by import and the API.

## Tests

- `resolveSeo`: unit tests for each fallback chain, url patterns, locales and alternates, robots, every JSON-LD type, and the FAQ, HowTo and extra nodes.
- DB tests: `seo` stored and versioned; slug change creates a 301 and avoids chains; sitemap/robots/llms output for a seeded org; audit findings; import/export round trip including `seo`, site and redirects; Markdown output.
- Admin component tests: search preview truncation and counters, checklist rules, FAQ editor.
- JSON-LD validated structurally (`@context`, `@type`, required properties per type, as Google's rich results require).

## Acceptance

- [x] A starter site can render complete `<head>` tags from the `seo` block alone
- [ ] Demo posts and FAQ pages pass Google's Rich Results Test (manual check, documented)
- [x] robots.txt, llms.txt, sitemap index and redirects are served per environment
- [x] Non-production environments default to noindex

## Implementation notes

- **Rendering `<head>`**: besides the structured fields, the `seo` block carries `meta_tags`
  (`{ name | property, content }`), `link_tags` (canonical and hreflang) and `json_ld`. A site
  renders `<title>{seo.title}</title>`, one `<meta>` per `meta_tags` entry, one `<link>` per
  `link_tags` entry and one `<script type="application/ld+json">` per `json_ld` node.
- **Rich Results Test (manual, not yet run)**: publish a post and a page with an FAQ in an
  environment whose `base_url` is public, open the rendered page in Google's Rich Results Test
  (or paste the page's HTML), and check that BlogPosting, FAQPage and BreadcrumbList are detected
  without errors. The structural checks the test performs for required properties are covered by
  `api/tests/unit/seo/json-ld.test.ts` and reported by the SEO audit (`invalid_structured_data`).
- **Collection items** carry `seo` and `seo_fields` in `meta`, so they can't collide with a
  collection field named `seo`. There is no single-item delivery route, so only lists carry them.
- **Slug changes**: `PATCH|PUT /v2/pages/<type>/<slug>/` and `PATCH /v2/posts/<slug>/` accept `slug`.
- **Redirect lookup**: `GET /v2/seo/redirects/?path=/old` returns the match (wildcards substituted)
  and counts a hit; without `path` it lists active redirects.
- **Sitemaps**: child sitemap URLs in the index are `<base_url>/sitemaps/<name>.xml`; sites proxy
  `/sitemap.xml` and `/sitemaps/*` to the API. Collections appear when their `schema.seo` has a
  `url_pattern`.
- **Audit**: the API can't tell environment types apart, so the Admin UI passes
  `?environment=production` for production environments.
- **Non-production noindex**: `provisionEnvironment` calls the internal
  `PUT /v2/internal/organizations/:id/site-defaults` with `{ noindex: true }` for non-production
  environments; the API sets a value only where the environment has none.
- **Schema editing**: there is no page type / collection schema editor in the Admin UI yet, so
  `schema.seo` is set through `/v2/admin/page-types/`, `/v2/admin/collections/` or import.
