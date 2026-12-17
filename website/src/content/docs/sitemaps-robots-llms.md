---
title: Sitemaps, robots.txt, llms.txt and redirects
nav: Sitemaps, robots, llms.txt
description: Serve sitemaps, robots.txt with AI crawler rules, llms.txt, Markdown versions of content, and redirects from the API, per environment.
updated: 2026-12-16
---

> **In development** with [spec 039](https://github.com/sirforce/loomwork/blob/main/specs/039-seo-sharing-structured-data.md), except the blog sitemap and feeds, which work today. Details may change before release.

Your site should serve these files at its own URLs. The API generates them per environment, and your site passes them through.

## Routes

| Route | Content |
|-------|---------|
| `GET /v2/seo/site/` | Public site settings: name, base URL, default locale, default share image, organization |
| `GET /v2/seo/robots.txt` | robots.txt from the environment's `noindex` setting, AI crawler rules and the sitemap URL |
| `GET /v2/seo/sitemap.xml` | A sitemap index |
| `GET /v2/seo/sitemaps/pages.xml`, `posts.xml`, `<collection-key>.xml` | Child sitemaps with `lastmod`, `hreflang` alternates and images |
| `GET /v2/seo/llms.txt` | A summary and links to key pages ([llmstxt.org](https://llmstxt.org) format) |
| `GET /v2/seo/llms-full.txt` | Full content as Markdown |
| `GET /v2/seo/redirects/` | Active redirects `{ from, to, status }` |
| `GET /v2/pages/{type}/{slug}/?format=md`, `/v2/posts/{slug}/?format=md` | One item as clean Markdown |
| `GET /v2/feeds/rss/`, `/v2/feeds/atom/`, `/v2/feeds/sitemap/` | Blog feeds and the blog-only sitemap (available today) |

## Pass-through routes

Serve each file from your site's root and cache it. In Next.js:

```ts
// app/robots.txt/route.ts
import { cms } from '@/lib/cms';

export const revalidate = 3600;

export async function GET() {
  return new Response(await cms.seo.robots(), { headers: { 'Content-Type': 'text/plain' } });
}
```

Do the same for `sitemap.xml` (`cms.seo.sitemap()`), `llms.txt` (`cms.seo.llms()`) and `llms-full.txt` (`cms.seo.llmsFull()`). In .NET the methods are `Seo.RobotsAsync()`, `Seo.SitemapAsync()` and `Seo.LlmsAsync()`.

## AI crawlers

Site settings include an allow or disallow rule per AI crawler (for example GPTBot, ClaudeBot, PerplexityBot, Google-Extended and CCBot), turned into robots.txt rules. Editors change them in **Settings → SEO**.

## Redirects

Redirects have a `from` path (with an optional `*` wildcard), a `to` URL and a status: 301, 302, 307, 308 or 410 (gone). When the slug of a published page or post changes, Loomwork creates a 301 from the old URL automatically and updates older redirects that pointed at it, so redirects never chain.

Apply them in middleware or at the edge:

```ts
// middleware.ts (Next.js)
import { NextResponse, type NextRequest } from 'next/server';
import { cms } from '@/lib/cms';

let cache: { at: number; rules: Awaited<ReturnType<typeof cms.seo.redirects>> } | undefined;

export async function middleware(req: NextRequest) {
  if (!cache || Date.now() - cache.at > 60_000) cache = { at: Date.now(), rules: await cms.seo.redirects() };
  const rule = cache.rules.find((r) => r.from === req.nextUrl.pathname);
  if (!rule) return NextResponse.next();
  if (rule.status === 410) return new NextResponse(null, { status: 410 });
  return NextResponse.redirect(new URL(rule.to, req.url), rule.status);
}
```

This example matches exact paths only. Add wildcard matching if you use `*` rules.

Editors manage redirects in **Settings → Redirects**, with hit counts. Through the API, `/v2/admin/redirects/` has full create, read, update and delete.
