---
title: Rendering SEO
nav: Rendering SEO
description: Render complete head tags from the API's resolved seo block, with titles, canonicals, Open Graph, X cards, hreflang and JSON-LD, in any framework.
updated: 2026-12-16
---

> **In development.** The `seo` block and the `/v2/seo/*` routes are being built now ([spec 039](https://github.com/sirforce/loomwork/blob/main/specs/039-seo-sharing-structured-data.md)). This page describes the specified behaviour; details may change before release. The client helpers below already exist.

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
| Title | item `seo.title` → the type's `title_template` (such as `{title} \| {site_name}`) → the item's title |
| Description | `seo.description` → the type's `description_field` → post summary → the answer summary → the first 160 characters of the text, cut at a word |
| Canonical | `seo.canonical_url` → `base_url` + the type's `url_pattern` |
| Robots | `noindex`/`nofollow` from the item or the whole environment; always `max-image-preview:large` |
| Share image | `og_image` → the type's `image_field` → featured image → the site's default image |

Non-production environments are `noindex` by default, so staging never competes with production in search.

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
import { createClient, headTags, renderHeadTags } from '@loomwork/client';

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
import { renderHeadTags } from '@loomwork/client';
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
import { safeJsonLd } from '@loomwork/client';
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
