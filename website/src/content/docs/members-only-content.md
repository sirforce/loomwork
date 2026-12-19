---
title: Members-only content
description: Restrict pages, posts and collection items to visitors with an access tag. Your site signs visitors in; a signed token tells the API what each may read.
updated: 2026-12-19
---

Some content is for some visitors: a members' area, a course, pricing for partners, a post that subscribers read first. Loomwork can keep a page, post or collection item away from everyone except visitors who hold one of its **access tags**.

Loomwork does not sign your visitors in, store them or sell memberships. Your site does that, however it likes. What Loomwork does is check a token your site signs, and filter.

> **Media stays public.** Images and files in the media library have public addresses, by design ([Security](/docs/security/#media-is-public)). A restricted page's images can be opened by anyone who has their address, and `GET /v2/media/` lists files to any read key. Do not put what must stay private in an image or a download. The same goes for links you write inside rich text.

## How it fits together

1. An editor restricts an item and gives it tags, for example `members`.
2. An Admin makes the environment's **visitor signing secret** and puts it on the site's server.
3. A visitor signs in **on your site**. Your site knows which tags that visitor holds.
4. For each request, your site's server signs a token that says so, and sends it to the API beside its key.
5. The API returns the restricted items whose tags the visitor holds, and marks the response as not cacheable.

Without a matching token, a restricted item is not there: not at its address, not in a list or a count, not in search.

## Restrict an item

In the Admin UI, open the item and use **Visitor access** in the side column: **Everyone**, or **Only visitors with a tag**, and the tags. It is saved with its own button, apart from the content, because it is not a draft: it takes effect at once, for every language, whether or not the item has unpublished changes. Lists mark restricted items **Members only**.

With a write key, send `access` when you create or update an item:

```bash
curl -X PATCH -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{"access":{"mode":"restricted","tags":["members","gold"]}}' \
  "$API/v2/pages/guide/pricing/"
```

- `mode` is `public` (the default) or `restricted`.
- `tags`: up to 20, each lower-case letters, digits, `-` and `_`, at most 50 characters. A visitor needs **any one** of them. A restricted item with no tags is visible to no visitor.
- Leave `access` out of an update and it is unchanged. Send only `mode` and the tags stay as they are, so you can open an item and restrict it again without retyping them.
- Reads return it: `access` on a page and a post, `meta.access` on a collection item. `GET /v2/admin/content-items/?access=restricted` lists what is restricted.

## The signing secret

**Settings → Visitor access** (Admins and Owners), or with a write key:

| Route | |
|---|---|
| `GET /v2/admin/visitor-access/` | Whether there is a secret, when it was made, its last four characters, and the `audience` to sign for |
| `POST /v2/admin/visitor-access/secret/` | Makes the secret. **It is shown once**: store it on your site's server |
| `POST /v2/admin/visitor-access/secret/rotate/` | Replaces it. `{ "grace_hours": 24 }` (0 to 168) keeps the old one working that long, so the site can change over without anyone being signed out of the content |
| `DELETE /v2/admin/visitor-access/secret/previous/` | Stops accepting the replaced secret now |
| `DELETE /v2/admin/visitor-access/secret/` | Removes it. No visitor can then read restricted content |

Each environment has its own secret. It is stored encrypted, is not part of packages or backups, and every change to it is in the [audit log](/docs/audit-log/), without the secret.

## The token

Send it as `X-Loomwork-Visitor-Claims`, beside your key, from your server. It is a JWT signed with HS256:

| Claim | |
|---|---|
| `sub` | Your id for the visitor (1 to 200 characters). Not used to decide anything. Never put an email address or anything private here |
| `access` | The tags the visitor holds (up to 50) |
| `aud` | The environment's id: the `audience` shown beside the secret |
| `iat`, `exp` | Whole seconds. A token lives **at most 15 minutes** (`exp - iat <= 900`); 60 seconds of clock difference is allowed |

Sign a new token for each request or each page. It is cheap, and a token that lives minutes limits what a copied one is worth.

```ts
import { createClient, signVisitorClaims } from '@loomwork-cms/client';

const cms = createClient({ baseUrl: process.env.LOOMWORK_API_URL!, token: process.env.LOOMWORK_READ_TOKEN! });

// In a request handler, once you know who the visitor is:
const claims = await signVisitorClaims({
  secret: process.env.LOOMWORK_VISITOR_SECRET!,
  audience: process.env.LOOMWORK_VISITOR_AUDIENCE!,
  subject: user.id,
  tags: user.isGold ? ['members', 'gold'] : ['members'],
});
const forThisVisitor = cms.withVisitor(claims); // a client for one visitor, for one request
const page = await forThisVisitor.pages.getOrNull('guide', 'pricing');
```

```csharp
var claims = VisitorClaims.Sign(secret, audience, subject: user.Id, tags: ["members"]);
var page = await cms.WithVisitor(claims).Pages.GetOrNullAsync<Guide>("guide", "pricing");
```

```bash
# Any language: HS256 over base64url(header).base64url(payload)
curl -H "Authorization: Bearer $LOOMWORK_READ_TOKEN" -H "X-Loomwork-Visitor-Claims: $TOKEN" "$API/v2/pages/guide/pricing/"
```

Rules the API holds to:

- **Only beside a key of the same environment.** A token is checked against the secret of the environment your key belongs to, and its `aud` must be that environment. A token for staging does nothing in production.
- **A token that is sent must be good.** A forged, expired or mis-addressed token gets `401` with code `VISITOR_CLAIMS_INVALID` and `details.reason`: `expired`, `signature`, `audience`, `lifetime`, `not_yet_valid`, `claims`, `algorithm`, `malformed`, or `not_configured` when the environment has no secret. It is never quietly ignored. On `expired`, sign a new one.
- Only HS256. A token that names another algorithm, or none, is refused.
- A visitor who is not signed in: send no header.

## What "not there" covers

For a read without a matching token, a restricted item:

- answers `404` at its address, exactly as an address that never existed (also `?format=md`);
- cannot be found by what a public item stores about it: page search, `fields.<key>` filters and sorting work on the fields as the reader gets them, with references to restricted items already taken out;
- is in no list, and not in `meta.count` or the page links;
- is not in page or post search, an author's, category's or tag's `recent_posts`, or a post's `next_post` and `previous_post`;
- is not in the [product catalog](/docs/products/), a product's related products, a quote or a checkout;
- is **removed where a public item refers to it**, at every depth and with `levels=1` too: a single reference becomes `null`, an entry in a list of references is dropped;
- is not counted in the `item_count` and `page_count` a read key gets from the content model.

And for everyone, token or not:

- [feeds, sitemaps, `llms.txt` and `llms-full.txt`](/docs/sitemaps-robots-llms/) never hold a restricted item. They are written for crawlers and caches;
- a restricted item is always `noindex`, and gets no [generated share card](/docs/seo/#generated-share-cards);
- a restricted page or post that is renamed gets no automatic redirect, because redirects are listed to every reader. A redirect made while the item was still public stays, and names its address: delete it in **Settings → Redirects** if that matters.

Restricting takes effect at once in the API. A feed or sitemap already fetched may be held for up to five minutes by caches between the API and its readers (they are served `max-age=300`), so an item that was public a minute ago can still be in one.

**Who sees everything:** a read with a **write key and `preview=1`**, which is how the Admin UI reads. A write key without `preview=1` reads as a visitor does. [Preview links](/docs/preview/#shareable-preview-links) show the one item they were made for, whatever its access.

## Caching

This is the part to get right on your site.

- A response to a request that carried a token has `Cache-Control: private, no-store`. Responses without one are cacheable as before, and hold only public content.
- Every response to a request with a key has `Vary: X-Loomwork-Visitor-Claims`, so a cache in front of the API keeps the two apart.
- **A page you rendered with a visitor's token must not be stored where other visitors are served from**: not a CDN, not a framework's page or data cache, not a build. Render it for each request.
- `cms.withVisitor(claims)` fetches with `cache: 'no-store'` and drops any shared caching the client was set up with (`next: { revalidate }`).

A pattern that keeps the public site fast: serve everyone the cached, public pages, and render per request only for visitors who are signed in.

### Next.js starter

A working example ships with the starter. Set `LOOMWORK_VISITOR_SECRET` and `LOOMWORK_VISITOR_AUDIENCE`, and for the **demo sign-in** `DEMO_MEMBER_PASSPHRASE` (12 characters or more).

- `/members` signs a visitor in and lists what their tags open. The demo sign-in is one shared passphrase, there so the example works end to end. **Replace `src/app/api/members/sign-in/route.ts` with your real sign-in.**
- `src/lib/members.ts` keeps the session in a signed, HTTP-only cookie and signs the token for each request.
- `src/proxy.ts` sends a request that carries the member cookie to `src/app/[lang]/members-view/`, which renders the same site for that visitor with `dynamic = 'force-dynamic'`. Everyone else keeps getting the statically cached pages, which never contain restricted content.

### Astro, Nuxt and SvelteKit starters

The same three steps, in your framework's terms:

1. After your sign-in, keep the visitor's id and tags in a server-side session or a signed, HTTP-only cookie.
2. In server code that runs **per request** (Astro: an on-demand rendered page with `export const prerender = false`; Nuxt: a server route or a page with `routeRules` that turn off caching and prerendering for it; SvelteKit: a `+page.server.ts` `load` with `export const prerender = false`), sign the token and read with `cms.withVisitor(claims)`.
3. Do not prerender or cache those pages. Send `Cache-Control: private, no-store` on them.

Keep the secret in a server-only variable (`LOOMWORK_VISITOR_SECRET`): never one that your framework exposes to the browser (`PUBLIC_`, `NUXT_PUBLIC_`, `VITE_`).

### ASP.NET Core starter

Sign in with ASP.NET Core authentication as usual, keep the tags as claims on the user, and in a page model:

```csharp
var tags = User.FindAll("loomwork_tag").Select(c => c.Value);
var claims = VisitorClaims.Sign(config["Loomwork:VisitorSecret"]!, config["Loomwork:VisitorAudience"]!, User.FindFirstValue(ClaimTypes.NameIdentifier)!, tags);
Guide = await cms.WithVisitor(claims).Pages.GetOrNullAsync<Guide>("guide", slug);
Response.Headers.CacheControl = "private, no-store";
```

Do not put `[ResponseCache]` or output caching on those pages, and do not register a client that holds claims as a singleton: `WithVisitor` gives a client for one request.

## Rules of your own: the hook

`content:access:before_read` is a [hook](/docs/hooks/) that runs once for each request that carries a valid token, before anything is read. It gets the route, the visitor's `sub` and their tags, and can only take access away:

```json
{ "target": { "route": "/v2/pages/:pageType/:slug/", "params": { "pageType": "guide", "slug": "pricing" } },
  "visitor": { "sub": "user-7" },
  "input": { "tags": ["members", "gold"] } }
```

- A transform (or a gate's `patch`) returns fewer tags: `{ "tags": ["members"] }`.
- A gate that refuses takes all the visitor's tags away for this request. The request is still answered, with public content.
- **It never fails open.** A hook that errors, does not answer in time, or answers with something that cannot be used (a tag the token did not hold, an extra key) leaves the visitor with no tags for that request, whatever the hook's own failure setting. A hook here exists to take access away, so a broken one must not hand everything back. Keep it fast: it runs on every request with a token.
- **It decides about the visitor, not about single items.** It sees the route and its parameters, not the items a list, a search or an expanded reference will return. A rule that refuses one address leaves the same item in lists. To tell items apart, give them different tags ("members-until-friday") and decide in the hook, or on your site, who holds which tag.

## Good to know

- Access is the item's, not a version's or a language's. There is no "restricted draft of a public page". Saving `access` on its own makes no new version and does not publish a draft that is waiting.
- A visitor who may read an item sees all of its tags in `access.tags`, not only the one they hold. Do not put anything in a tag's name that members should not see.
- A [content hook](/docs/hooks/) cannot change an item's access.
- Changing an item's access is a content update: it fires the usual [webhooks](/docs/webhooks/) and is in the audit log.
- Packages and backups carry each item's access. A package made before this feature says nothing about it: importing one leaves the access of existing items as it is, in every mode. The signing secret is not in packages or backups; an import or a restore leaves the environment's secret as it is.
- The signing secret is stored encrypted with the installation's `COMMERCE_SECRET_KEY`. If that key is changed, the stored secret can no longer be read and tokens are refused as `not_configured`: make a new secret.
- Rate limits count your server's requests as before; pass the visitor's address as for [forms](/docs/forms/) if you use per-visitor limits.
- The MCP server reads as its key does, without visitor tokens. Its `set_visitor_access` tool restricts or opens an item, after asking.
