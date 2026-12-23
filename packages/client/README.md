# @loomwork-cms/client

TypeScript client for the [Loomwork](https://loomwork.link) headless CMS API. No dependencies; works in
Node 18+, browsers and edge runtimes.

```bash
npm install @loomwork-cms/client
```

> Version 0.x: early releases. Minor versions may change the API until 1.0; pin a version and read the
> [changelog](https://github.com/sirforce/loomwork/blob/main/CHANGELOG.md) before upgrading.

```ts
import { createClient, headTags, renderHeadTags } from '@loomwork-cms/client';

const cms = createClient({
  baseUrl: process.env.LOOMWORK_API_URL!,   // e.g. http://localhost:3800
  token: process.env.LOOMWORK_READ_TOKEN!,  // an environment read key
  locale: 'en',
});

const home = await cms.pages.get<{ headline: string }>('landing-page', 'home');
const { data: posts } = await cms.posts.list({ pageSize: 10, category: 'guides' });
const { data: faq } = await cms.collections.list<{ question: string; answer: string }>('faq');

// <head>: every page, post and collection item carries a resolved `seo` block
const tags = headTags(home.seo!);      // framework-neutral elements
const html = renderHeadTags(home.seo!); // or an HTML string (JSON-LD safely escaped)
```

## API

| Area | Methods |
|------|---------|
| Pages | `pages.list(type, opts)`, `pages.get(type, slug, opts)`, `pages.getOrNull(...)`, `pages.search(query, opts)` (`"*"` = pages without a type) |
| Posts | `posts.list({ author, category, tag, excludeBody, page, pageSize })`, `posts.get(slug)`, `posts.getOrNull(slug)`, `posts.search(query)` |
| Collections | `collections.list(key, opts)`, `collections.many([keys], opts)` |
| Taxonomy | `authors`, `categories`, `tags`: `.list({ includeRecentPosts })`, `.get(slug)` |
| SEO | `seo.site()`, `seo.robots()`, `seo.llms()`, `seo.llmsFull()`, `seo.sitemap()`, `seo.redirects()` |
| Content model | `schema.pageTypes()`, `schema.collections()`, `schema.components()`: each type's fields, components and SEO settings, and the component library that page types share (a read key is enough) |
| Media | `media.list({ page, pageSize, type, search })` |
| Forms | `forms.get(key)`, `forms.submit(key, { answers, hidden, started_token, turnstile_token })` (or the plain `{ name, email, message }` contact body), `forms.event(key, "view" \| "start")`, `forms.uploadFile(key, field, file, { filename?, visitorIp? })` for a file field (its result is the field's answer) |
| Commerce | `commerce.products({ category })`, `commerce.product(slug)`, `commerce.quote(lines, { visitorIp })`, `commerce.checkout({ provider, lines, success_url, cancel_url })`, `commerce.capturePayPal(orderId, token)`, `commerce.orderStatus(orderId, token)`; money is integer minor units |
| Feeds | `feeds.rss()`, `feeds.atom()` |

Options on reads: `locale`, `preview` (drafts; requires a write key, server-side only), `levels` (reference depth 1-5).
Client options: `baseUrl`, `token`, `locale`, `preview`, `fetch` (custom fetch) and `requestInit` (merged into every
request, e.g. Next.js caching options).

Errors are thrown as `LoomworkError` with `status`, `code`, the API `message` and `body` (the whole answer, for example `body.details.problems` of a `422 CONTENT_INVALID`); `getOrNull` returns `null` for 404s.

## Hooks

Types and a verifier for [hooks](https://loomwork.link/docs/hooks/): code that runs before content is written, a
form response is stored or a review is decided, and can change or refuse it.

```ts
import { verifyHookSignature, type HookRequestBody, type HookDefinition } from '@loomwork-cms/client';

// In an HTTP gate: check the request really came from Loomwork (also works for webhook deliveries)
const raw = await request.text();
if (!(await verifyHookSignature(raw, request.headers, process.env.LOOMWORK_GATE_SECRET!))) {
  return new Response('Bad signature', { status: 401 });
}
const { event, payload } = JSON.parse(raw) as HookRequestBody;
return Response.json({ allow: true });
```

`verifyHookSignature(rawBody, headers, secret, { toleranceSeconds })` refuses a wrong signature and a timestamp
more than five minutes from now. `HOOK_EVENTS` lists every event; `HookDefinition`, `HookPayload`, `HookContext`
and `GateResult` type a code hook.

MIT licensed.
