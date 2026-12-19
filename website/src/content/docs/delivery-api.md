---
title: Delivery API
description: Read pages, posts, collections and media over REST with curl, the TypeScript client or the .NET client, including auth, pagination, levels, preview and locales.
updated: 2026-12-19
---

The delivery API is plain REST and JSON under `/v2/`. Every path ends with a trailing slash.

## Authentication

Send an environment key with every request, either as a header (recommended) or a query parameter:

```bash
curl "$LOOMWORK_API_URL/v2/pages/*/home/" -H "Authorization: Bearer $LOOMWORK_READ_TOKEN"
curl "$LOOMWORK_API_URL/v2/pages/*/home/?auth_token=$LOOMWORK_READ_TOKEN"
```

Query parameters end up in logs and browser history, so prefer the header. Write keys must never be sent in the query string; the API rejects them there. A missing or invalid key returns `401`; a read key on a write route returns `403`.

A read key may only `GET` the content model under `/v2/admin/page-types/` and `/v2/admin/collections/` (what the clients and the codegen CLI read). Every other `/v2/admin/*` route needs a write key.

## Endpoints

| Method and path | Returns |
|-----------------|---------|
| `GET /v2/pages/{page_type}/` | Pages of one type (`*` for single pages) |
| `GET /v2/pages/{page_type}/{slug}/` | One page |
| `GET /v2/pages/search/?query=…` | Full-text page search; optional `page_type` |
| `GET /v2/posts/` | Blog posts; filters `author_slug`, `category_slug`, `tag_slug`; `exclude_body=true` for lean lists |
| `GET /v2/posts/{slug}/` | One post |
| `GET /v2/posts/search/?query=…` | Post search |
| `GET /v2/authors/`, `/v2/authors/{slug}/` | Authors; `include=recent_posts` adds their latest posts |
| `GET /v2/categories/`, `/v2/tags/` (and `/{slug}/`) | Taxonomies; `include=recent_posts` |
| `GET /v2/content/{collection_key}/` | Items of one collection |
| `GET /v2/content/?keys=faq,locations` | Items of several collections in one request |
| `GET /v2/media/`, `/v2/media/{id}/` | Media library records |
| `GET /v2/feeds/rss/`, `/v2/feeds/atom/`, `/v2/feeds/sitemap/` | Blog feeds and the blog sitemap |

The [API reference](/docs/api-reference/) built into every API server lists every route, including the write routes.

## Common query parameters

| Parameter | Default | Meaning |
|-----------|---------|---------|
| `page` | `1` | Page number |
| `page_size` | `10` | Items per page, 1 to 100 |
| `locale` | `en` | Locale to return; falls back to the environment's default locale |
| `levels` | `2` | Reference expansion depth, 1 to 5 (pages and collections) |
| `preview` | off | `preview=1` returns drafts; requires a write key (see [Preview mode](/docs/preview/)). Responses then also say whether a published item has a newer draft: `has_unpublished_changes` on a page or post, `meta.status` and `meta.has_unpublished_changes` on collection items |
| `order` | | Sort, for example `-published` or `fields.date` (pages and collections) |
| `fields.<key>` | | Filter pages by a field value, for example `fields.industry=Retail` |

## Members-only content

A page, post or collection item can be restricted to site visitors who hold an access tag. Reads return `access` (`{ "mode": "public" | "restricted", "tags": [] }`; `meta.access` on collection items), and a restricted item is simply absent, from its address, lists, counts and references, unless the request carries a signed token for a visitor who holds one of its tags (`X-Loomwork-Visitor-Claims`). See [Members-only content](/docs/members-only-content/).

## Pagination

Lists return a `meta` object next to `data`:

```json
{
  "meta": { "count": 42, "previous_page": 1, "next_page": 3 },
  "data": []
}
```

`count` is the total number of matching items. Keep requesting `next_page` until it is `null`.

## Responses

A page:

```json
{
  "data": {
    "slug": "acme",
    "page_type": "case-study",
    "status": "published",
    "published": "2026-11-02T09:00:00.000Z",
    "updated": "2026-11-20T14:12:00.000Z",
    "fields": {
      "headline": "How Acme cut publishing time in half",
      "hero_image": "https://media.example.com/media/acme-hero.jpg",
      "related": [{ "slug": "globex", "fields": { "headline": "…" } }]
    }
  }
}
```

A collection list is keyed by collection:

```json
{
  "meta": { "count": 2, "previous_page": null, "next_page": null },
  "data": {
    "faq": [
      { "question": "Do you ship abroad?", "answer": "<p>Yes…</p>", "meta": { "id": 12 } }
    ]
  }
}
```

Errors are JSON with a `message` (and often a `code`), and an HTTP status that means what it says: `400` invalid parameters, `401` no valid key, `403` wrong key type, `404` not found, `429` rate limited.

## TypeScript client

`@loomwork-cms/client` has no dependencies and runs in Node 18+, browsers and edge runtimes. It isn't published to npm yet; until it is, use it from the repository (`packages/client`), for example as a workspace or `file:` dependency.

```ts
import { createClient, LoomworkError } from '@loomwork-cms/client';

const cms = createClient({
  baseUrl: process.env.LOOMWORK_API_URL!, // e.g. http://localhost:3800
  token: process.env.LOOMWORK_READ_TOKEN!,
  locale: 'en',
});

// Pages: typed fields
type CaseStudy = { headline: string; hero_image?: string; body: string };
const study = await cms.pages.get<CaseStudy>('case-study', 'acme', { levels: 2 });
const home = await cms.pages.getOrNull('*', 'home'); // null on 404

// Posts with filters and pagination
const { meta, data: posts } = await cms.posts.list({ category: 'guides', page: 1, pageSize: 10, excludeBody: true });

// Collections
const { data: faq } = await cms.collections.list<{ question: string; answer: string }>('faq');

// Taxonomy
const authors = await cms.authors.list({ includeRecentPosts: true });

try {
  await cms.posts.get('missing');
} catch (e) {
  if (e instanceof LoomworkError) console.log(e.status, e.code, e.message);
}
```

Per-request options are `locale`, `preview` and `levels`. Client options include `fetch` (a custom fetch) and `requestInit`, which is merged into every request, for example Next.js caching:

```ts
const cms = createClient({
  baseUrl: process.env.LOOMWORK_API_URL!,
  token: process.env.LOOMWORK_READ_TOKEN!,
  requestInit: { next: { revalidate: 300, tags: ['loomwork'] } },
});
```

## .NET client

`Loomwork.Client` targets .NET 8 and later. It isn't on NuGet yet; reference `packages/dotnet/src/Loomwork.Client` as a project until it is.

```csharp
// Program.cs
builder.Services.AddLoomworkClient(o =>
{
    o.BaseUrl = builder.Configuration["Loomwork:ApiUrl"]!;   // e.g. http://localhost:3800
    o.Token = builder.Configuration["Loomwork:ReadToken"]!;
    o.Locale = "en";
});
```

```csharp
// A Razor Page
public class PostModel(LoomworkClient cms) : PageModel
{
    public Post? Post { get; private set; }

    public async Task<IActionResult> OnGetAsync(string slug)
    {
        Post = await cms.Posts.GetOrNullAsync(slug);
        return Post is null ? NotFound() : Page();
    }
}
```

```csharp
// Typed page fields, lists and collections
public record CaseStudy(string Headline, string? HeroImage, string Body);

var study = await cms.Pages.GetAsync<CaseStudy>("case-study", "acme", new ReadOptions { Levels = 2 });
var posts = await cms.Posts.ListAsync(new PostListOptions { Category = "guides", PageSize = 10 });
var faq = await cms.Collections.ListAsync<FaqItem>("faq");
```

Field names map from `snake_case` JSON to PascalCase properties. Errors throw `LoomworkException` with `Status`, `Code` and `Message`; `GetOrNullAsync` returns `null` on 404.

## Writing content

Writes need a write key and a JSON body. They return `202 Accepted`. The write is applied before the response returns; there is no `job_id` to poll. Follow-up work such as webhook delivery still runs in the job worker after the response.

```bash
curl -X POST "$LOOMWORK_API_URL/v2/pages/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "page_type": "case-study",
    "slug": "initech",
    "status": "draft",
    "fields": { "headline": "Initech moves to structured content" }
  }'
```

| Content | Create | Update | Delete |
|---------|--------|--------|--------|
| Pages | `POST /v2/pages/` | `PATCH` or `PUT /v2/pages/{type}/{slug}/` | `DELETE /v2/pages/{type}/{slug}/` |
| Posts | `POST /v2/posts/` | `PATCH /v2/posts/{slug}/` | `DELETE /v2/posts/{slug}/` |
| Collection items | `POST /v2/content/` | `PATCH` or `PUT /v2/content/{key}/{id}/` | `DELETE /v2/content/{key}/{id}/` |
| Media | `POST /v2/media/` (multipart file, or JSON `{ "url": "…" }`) | `PATCH /v2/media/{id}/` (credit and licence fields) | `DELETE /v2/media/{id}/` |

`PATCH` keeps fields you leave out. Component pickers are replaced as a whole.
