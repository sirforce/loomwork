---
title: Rendering SEO
nav: Rendering SEO
description: Render complete head tags from the API's resolved seo block, with titles, canonicals, Open Graph, X cards, hreflang and JSON-LD, in any framework.
updated: 2026-12-16
---

Search, sharing and structured data shouldn't be something every front end reimplements. Loomwork resolves them on the server: each page, post and collection item carries a ready-to-render `seo` block, so your site doesn't need to know any fallback rules.

## The `seo` block

```json
"seo": {
  "title": "Cold brew at home | Ember & Oak Coffee",
  "description": "A 12-hour recipe for smooth, low-acid cold brew.",
  "canonical": "https://emberandoak.example/guides/cold-brew",
  "robots": "index,follow,max-image-preview:large",
  "open_graph": {
    "title": "Cold brew at home",
    "description": "A 12-hour recipe for smooth, low-acid cold brew.",
    "url": "https://emberandoak.example/guides/cold-brew",
    "type": "article",
    "image": "https://media.example.com/cold-brew.jpg",
    "image_alt": "Glass of cold brew",
    "site_name": "Ember & Oak Coffee",
    "locale": "en"
  },
  "twitter": { "card": "summary_large_image", "site": "@emberandoak" },
  "alternates": [
    { "hreflang": "fr", "href": "https://emberandoak.example/fr/guides/cold-brew" },
    { "hreflang": "x-default", "href": "https://emberandoak.example/guides/cold-brew" }
  ],
  "json_ld": [
    { "@context": "https://schema.org", "@type": "BlogPosting", "headline": "Cold brew at home" }
  ]
}
```

Delivery responses also include `seo_fields`, the raw values editors typed, for building editing tools. Add `?seo=0` to leave both out of large list responses.

## How values are resolved

Editors can set every value per item and per locale. When they don't, the API fills the gaps:

| Value | First set value wins |
|-------|----------------------|
| Title | item `seo.title` → the type's `title_template` (such as `{item.title} \| {site.name}`) → the site's default title template → the item's title |
| Description | `seo.description` → the type's `description_field` → the type's `description_template` → the site's default description template → post summary → the answer summary → the first 160 characters of the text, cut at a word |
| Canonical | `seo.canonical_url` → `base_url` + the type's `url_pattern` |
| Robots | `noindex`/`nofollow` from the item or the whole environment; always `max-image-preview:large` |
| Share image | `og_image` → the type's `image_field` → featured image → a [generated share card](#generated-share-cards) → the site's default image |

Non-production environments are `noindex` by default, so staging never competes with production in search.

### Variables

Titles, descriptions and share text can hold variables, in an item's own SEO values (`title`, `description`,
`og_title`, `og_description`, `og_image_alt`), in a type's `title_template` and `description_template`, and in the
site's default templates (**Settings → SEO**, or `seo_defaults` in the site settings).

| Variable | Value |
|---|---|
| `{item.title}`, `{item.slug}`, `{item.summary}` | the item's title and slug; a post's summary |
| `{item.<field>}` | a field of the page or collection item, by its key (text, a number, true or false) |
| `{site.name}` | the site's name |
| `{type.name}` | the name of the page type or collection; "Post" for a post |
| `{locale}` | the locale of the response |
| `{page_number}` | the page of a paged view: pass `?page_number=3` when you read the page or post; empty on page 1 |

- The API returns the **resolved** text in `seo`; `seo_fields` holds what the editor wrote, and `seo_fields.variables`
  lists which of its fields hold variables (the API keeps that list; you do not send it).
- **Text saved before variables existed is not touched.** A title that says `How to use {title}` stays exactly
  that until someone changes it. From then on its variables are filled.
- **An empty variable disappears with what it leaves hanging**: the separator beside it, a comma or colon before
  it, empty brackets. `{item.title} | {item.city} | {site.name}` for an item with no city is `Title | Site`.
  Values themselves are never altered.
- A value is text and is never read for variables again: a title that contains `{site.name}` is shown as it is.
- A name that is not a variable is refused when you save that text, and the answer names it. Braces around
  other text (`{ like this }`) are just text. A type's templates can only name fields the type has. If you read
  `seo_fields` and write them back, send only what you changed.
- A type's `title_template` keeps every name it took before (`{title}`, `{site_name}`, `{separator}`,
  `{fields.<key>}`, `{<field key>}`) with the same meaning.
- `GET /v2/admin/seo/variables/` lists the variables, for a picker of your own.

```bash
curl -X PATCH -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{"status":"published","seo":{"title":"{item.name} | {type.name} | {site.name}","description":"{item.course}, {item.price} euro"}}' \
  "$API/v2/pages/dish/chowder/"
```

## Generated share cards

A published item with no image of its own gets one drawn: a 1200×630 PNG with its title, its description, the
site name, the host and the site logo, in the colours and fonts of the [site theme](/docs/themes/). There is one
card per locale. Its URL appears in `open_graph.image` and `twitter.image` like any other share image.

- **Cards are drawn in the background**, some seconds after a publish, by the worker. A read never waits for one:
  until the card exists the item has the site's default image, or none.
- **Which items:** published, not `noindex`, with a URL (the type has a `url_pattern`) and no `og_image`, image
  field or featured image. Drafts never get one. An environment that is `noindex` as a whole, as Development and Staging
  are by default, draws none: turn that off in **Settings → SEO** to see cards there.
- **They follow the content.** Change the title, the description, the site name, the base URL, the logo or the
  theme, and the cards concerned are redrawn; the file name changes with the content, so caches never show an old
  card. Unpublish or delete an item, or give it an image, and its card is removed.
- **Scripts:** Latin (with accents and Vietnamese), Greek, Cyrillic, Arabic and Hebrew, and emoji in one colour.
  Right-to-left titles are laid out right-to-left. A title in another script (Chinese, Japanese, Korean, Thai,
  Devanagari and others) gets no card and keeps the default image: the fonts for them are not shipped. The same
  goes for a few symbols the fonts lack, such as arrows (→), stars (★) and subscripts; the item's SEO tab says so.
- **Contrast:** when the theme's text colour would be hard to read on its background (below 4.5:1), the card uses
  black or white instead.
- **Logo:** a PNG, JPEG, WebP, AVIF or GIF up to 2 MB, set in **Settings → SEO**. An SVG logo is left off the card.

In the Admin UI, an item's **SEO** tab shows its card (or why it has none) with **Regenerate**, and **Settings →
SEO** has **Redraw all**, for after you replace the logo file at the same address (a redrawn card gets a new
address too, so caches pick it up). With a write key:

```bash
# What has been drawn
curl -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/admin/seo/share-cards/"
# One item, per locale: ready, pending, skipped (unsupported_characters, no_text, draw_failed) or none (noindex, no_url, has_image)
curl -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/admin/seo/share-cards/page/$ID/"
# Redraw one item, or everything (answers 202; the work is queued)
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{"type":"page","id":"'$ID'"}' "$API/v2/admin/seo/share-cards/redraw/"
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{"all":true}' "$API/v2/admin/seo/share-cards/redraw/"
```

An item's id comes from `GET /v2/admin/content-items/`. Cards are not part of exports or backups; they are drawn
again after an import or a restore. Set `SHARE_CARDS=off` on the API and the worker to switch them off.

## JSON-LD

`json_ld` is a list of schema.org nodes:

- `WebSite` and `Organization` (or the type you configure, such as `LocalBusiness`) on every item;
- a `BreadcrumbList` from the URL path;
- the item itself, as its type's `schema_type` (`WebPage`, `Article`, `BlogPosting`, `Product`, `Event`, `Recipe`, `Person` and others), with properties mapped from fields. Posts get `BlogPosting` with headline, dates, author (a `Person` with social links), image and publisher;
- `FAQPage` when the item has FAQ entries and `HowTo` when it has how-to steps;
- any extra JSON-LD an editor adds.

### Images and videos

When an image comes from the media library, the item's `image` (and `primaryImageOfPage` on web pages) is an
`ImageObject` rather than a plain URL: `contentUrl`, `width`, `height`, `caption` (the alt text), `creditText`,
`creator`, `license` and `acquireLicensePage`, each when known. Search engines use these for image credits and
licence details. Set them per file in **Content → Media** (credit line, creator, creator URL, licence, licence URL
and where to get a licence) or with `PATCH /v2/media/{id}/`; packages and backups carry them.

Pages with a video (a video hero, a case study clip) also get a `VideoObject` for each: `name`, `description`,
`thumbnailUrl` (the poster or the page image), `contentUrl` (an MP4 when there is one), `uploadDate` and `duration`.

The API's page sitemaps (`/v2/seo/sitemaps/<section>.xml`) list each page's main images (share image, hero,
featured, cover and gallery fields, up to 1,000) as `<image:image>` entries and its videos as `<video:video>`
entries, with the image and video sitemap namespaces declared.

## TypeScript: `headTags` and `renderHeadTags`

```ts
import { createClient, headTags, renderHeadTags } from '@loomwork-cms/client';

const post = await cms.posts.get('cold-brew');

// Framework-neutral elements: [{ tag: 'title', children }, { tag: 'meta', attrs }, …]
const tags = headTags(post.seo!);

// Or one HTML string for template-based sites
const html = renderHeadTags(post.seo!);
```

`renderHeadTags` HTML-escapes attribute values and escapes `<`, `>` and `&` inside JSON-LD, so content can never close the `<script>` element. Empty values are skipped.

### Astro

```astro
---
import { renderHeadTags } from '@loomwork-cms/client';
const post = await cms.posts.get(Astro.params.slug!);
---
<head>
  <Fragment set:html={renderHeadTags(post.seo!)} />
</head>
```

### Next.js (App Router)

Map the block to the Metadata API, and render JSON-LD in the page:

```tsx
// app/blog/[slug]/page.tsx
import type { Metadata } from 'next';
import { safeJsonLd } from '@loomwork-cms/client';
import { cms } from '@/lib/cms';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { seo } = await cms.posts.get(slug);
  if (!seo) return {};
  return {
    title: seo.title,
    description: seo.description ?? undefined,
    alternates: {
      canonical: seo.canonical ?? undefined,
      languages: Object.fromEntries((seo.alternates ?? []).map((a) => [a.hreflang, a.href])),
    },
    robots: seo.robots ?? undefined,
    openGraph: {
      title: seo.open_graph?.title ?? undefined,
      description: seo.open_graph?.description ?? undefined,
      url: seo.open_graph?.url ?? undefined,
      siteName: seo.open_graph?.site_name ?? undefined,
      images: seo.open_graph?.image ? [{ url: seo.open_graph.image, alt: seo.open_graph.image_alt ?? undefined }] : [],
      type: seo.open_graph?.type === 'article' ? 'article' : 'website',
    },
    twitter: { card: seo.twitter?.card ?? 'summary_large_image', site: seo.twitter?.site ?? undefined },
  };
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await cms.posts.get(slug);
  return (
    <article>
      {(post.seo?.json_ld ?? []).map((node, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(node) }} />
      ))}
      <h1>{post.title}</h1>
      <div dangerouslySetInnerHTML={{ __html: post.body ?? '' }} />
    </article>
  );
}
```

Use `safeJsonLd` rather than `JSON.stringify` for anything you place inside a `<script>` element.

## ASP.NET Core: `HeadTags.Render`

```cshtml
@* Pages/Shared/_Layout.cshtml *@
<head>
    <meta charset="utf-8" />
    @if (ViewData["Seo"] is Loomwork.Client.SeoBlock seo)
    {
        @Html.Raw(Loomwork.Client.HeadTags.Render(seo))
    }
</head>
```

```csharp
// In the page model
Post = await cms.Posts.GetOrNullAsync(slug);
ViewData["Seo"] = Post?.Seo;
```

`HeadTags.Render` HTML-encodes every value and escapes JSON-LD the same way as the TypeScript helper, so `Html.Raw` is safe here.

## Check your output

- View the page source and confirm one `<title>`, one canonical link and the JSON-LD scripts.
- Paste a URL into a rich results testing tool to validate structured data.
- Share a staging URL in a private chat to see the card. Remember staging is `noindex`.
