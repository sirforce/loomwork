# AGENTS.md: Loomwork Astro starter

An Astro 7 site that renders any Loomwork environment. Static by default (`astro build` writes `dist/`);
`LOOMWORK_ADAPTER=node` switches to a Node server with draft preview and a revalidation webhook. It is
content-model agnostic: it discovers page types, collections and URLs from the API and renders unknown
types from their fields. Instructions for developers and coding agents working on a site built from it.

## Commands

```bash
pnpm dev          # http://localhost:4101 (predev builds @loomwork-cms/client inside the monorepo)
pnpm test         # vitest + Astro container API: every route of six of the sample sets, no API needed
pnpm typecheck    # astro sync && tsc --noEmit
pnpm build        # static: dist/   (LOOMWORK_ADAPTER=node pnpm build && pnpm start for server mode)
pnpm test:smoke   # against a running build: SMOKE_BASE_URL=http://localhost:4101 SMOKE_SCAN_DIR=dist
```

In the monorepo, prefix with `pnpm --filter @loomwork-cms/starter-astro`. Run `pnpm test` and `pnpm typecheck`
after every change.

## Where content is fetched

- `src/lib/cms.ts` is the only place that creates `@loomwork-cms/client` clients. Secrets come from
  `astro:env/server` (declared in `astro.config.mjs`), so they never reach the browser. Responses are
  memoised in memory for `LOOMWORK_CACHE_TTL` seconds (a static build fetches each thing once; off in
  `astro dev`); `clearCache()` empties it. Preview uses `LOOMWORK_PREVIEW_TOKEN` and skips the cache.
- `src/lib/loomwork/` is framework-neutral and identical to the Next.js starter's: `site-index.ts`
  (discovery), `routing.ts` (paths → routes, `allRoutes()` for `getStaticPaths`), `content.ts` and
  `page-model.ts` (view models), `seo.ts`, `site.ts` (feeds, redirects, webhook signatures).
- `src/integrations/redirects.mjs` writes CMS redirects into `dist/_redirects` at build time;
  `src/middleware.ts` handles them in server mode.

## How a URL becomes a page

1. `src/pages/[...path].astro` lists every route with `getStaticPaths` (static) or renders on request
   (server mode). It calls `resolveRoute(index, path)` and gets a `Route`: `page`, `post`, `blog`, `item`,
   `collection` or `faq`. URLs come from each item's resolved `seo.url` (its type's `url_pattern`).
2. `buildPageModel(index, route, ds)` (`src/lib/loomwork/page-model.ts`) returns a `PageModel` with a `view`.
   For pages: `contact-page` → `contact`; `home`, `landing-page` or any page with a `sections` field →
   `landing`; every other page type → `detail` (generic, field by field via `detailView`).
3. `src/components/PageBody.astro` renders the model by `view`; `src/layouts/Base.astro` is the chrome and
   `<head>`. Sections render in `src/components/Section.astro`: the 8 core components have layouts; any
   other is `type: 'generic'` with `component` set to its key, rendered by `Fields.astro`.

## Adding a page type and its component

1. Create the type in Loomwork: the `create_page_type` MCP tool (write key) or the Admin UI. Give it a
   `seo.url_pattern` such as `/events/{slug}` and publish at least one page. Discovery finds types in use;
   list it in `LOOMWORK_PAGE_TYPES` if it has no published pages yet. It already renders as a `detail` view.
2. In `src/lib/loomwork/page-model.ts`, add a variant to `PageModel` (e.g. `{ view: 'event'; event: EventView }`)
   and, in `buildPageModel` under `case 'page'`, return it when `page.page_type === 'event'`, before the
   landing check. Build it from `page.fields` with the helpers in `content.ts` (`img`, `href`,
   `formatDate`, `describeFields`, `sectionsOf`, `heroView`).
3. Add `src/components/EventPage.astro` and a branch `{m.view === 'event' && <EventPage event={m.event} />}`
   in `src/components/PageBody.astro`.
4. Test it in `tests/unit/`: build the model with a `DataSource` whose `page()` returns your fields and render
   `PageBody` with the container API, as `tests/unit/samples.test.ts` does.
5. Inside the monorepo, make the same change to `starters/nextjs/src/lib/loomwork/`:
   `tests/unit/shared-core.test.ts` requires the two copies to be identical (it is skipped outside the monorepo).

Motion sections (parallax hero, pinned sequence, exploded view, image sequence, counters, story band, colour
switcher, feature spotlight; spec 059) are typed views in `motion.ts`, rendered from `motion-html.ts` and animated by
`motion-dom.ts`; see the README's "Motion sections". Keep anything that moves inside
`prefers-reduced-motion: no-preference`, and keep the content readable without JavaScript.

For a custom section layout, branch on `s.component` for generic sections in `Section.astro`, or add a typed
case to `sectionView` in `content.ts`.

## Preview and revalidation

- Static mode: content changes need a rebuild. Point a Loomwork webhook at your host's build hook, or run
  server mode with `LOOMWORK_BUILD_HOOK_URL` so `/api/revalidate` verifies the signature first.
- Server mode (`LOOMWORK_ADAPTER=node`) adds `/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about`,
  `/api/exit-preview` and `/api/revalidate` (`src/server/*.ts`, injected in `astro.config.mjs`). The webhook
  (`LOOMWORK_WEBHOOK_SECRET`) is verified, then the in-memory cache is cleared.

## Forms, analytics and demo notices

- Forms: published forms come from `GET /v2/forms/:key/` (`client.forms.get(key)`) and render with
  `@loomwork-cms/forms`; submissions go through an on-demand server route (pages stay prerendered), so keys
  and the Turnstile secret stay on the server. See the contact page and the README's forms section.
- Analytics: providers (GA4, Google Tag Manager, PostHog and others) are switched on by env vars and off
  when unset; see `.env.example`.
- `LOOMWORK_DEMO=true` shows the demo notice; leave it unset on a real site.
- Commerce (spec 057): when the CMS has a catalog (`index.commerce`), `src/pages/shop/[...rest].astro` (on demand)
  renders /shop, products, the cart and the thanks page from `commerce-html.ts`, `Shop.astro` mounts
  `commerce-dom.ts`, and `src/pages/api/commerce/*` call `/v2/commerce/…` through `commerceClient()` in `cms.ts`
  (the key stays on the server). Without a catalog the same route renders the CMS content at /shop
  (`loadContentPage()` in `src/lib/content-route.ts`, shared with the catch-all, which leaves /shop out of its
  prerendered paths). No new env vars; see the README's Commerce section.

## Notification banners (spec 061)

`src/lib/loomwork/banners.ts` and `banners.css` (shared core): `chrome()` puts the page's banners on `chrome.banners`;
`src/layouts/Base.astro` renders the stack under the demo bar and above the header and loads `/lw-banners.js`
(`src/pages/lw-banners.js.ts`) when the site has banners. The memoised index lives no longer than
`banners_next_change_at`. A static build shows the banners active at build time: rebuild when one starts or ends.

## Social links and sharing (spec 062)

`src/lib/loomwork/social.ts`, `social-icons.ts` and `social.css` (shared core). `chrome()` puts the cleaned
`site.social` on `chrome.social`; `SiteFooter.astro` lists it under the name and summary (not in the Loomwork credits
or demo panel). The `social_links` section (`heading`, `intro`, `anchor`, `links` of `network`/`platform`, `label`,
`url`) renders its own list or falls back to the site's. `buildPageModel` sets `model.share` (canonical URL via
`shareUrl`, never the request host) on posts, and on pages and collection items (`products` for the products
collection) when `site.sharing.enabled_on` includes them; `buildShopPage` does the same for products, whose head
comes from `productSeo()` (the API's product seo, else og:type product and the default variant's price).
`ShareBar.astro` renders the bar (after the body on posts, after the content elsewhere) and loads `/lw-share.js`
(`src/pages/lw-share.js.ts`) with `defer`, only on pages that show a bar. The script reports `share` events through
`window.loomwork.track` (the analytics adapter, with its consent).

## Env vars

`LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, `SITE_URL` (required); `LOOMWORK_MEDIA_ORIGINS`,
`LOOMWORK_PAGE_TYPES`, `LOOMWORK_COLLECTIONS`; server mode: `LOOMWORK_ADAPTER=node`,
`LOOMWORK_PREVIEW_TOKEN`, `LOOMWORK_PREVIEW_SECRET`, `LOOMWORK_WEBHOOK_SECRET`, `LOOMWORK_CACHE_TTL`,
`LOOMWORK_BUILD_HOOK_URL`. New server variables must also be declared in `env.schema` in `astro.config.mjs`.
The full list with comments is in `.env.example`.

## Deployment

Static: build with `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` and `SITE_URL` set and deploy `dist/`.
Server mode: `Dockerfile` builds from the repository root (`docker build -f starters/astro/Dockerfile .`)
and runs on port 4101. Outside the monorepo, replace `"@loomwork-cms/client": "workspace:*"` with the
published version.

## Rules

- Read secrets only from `astro:env/server`, in server code. Never put a key in a client script.
- Don't hard-code content: read it from the API so editors can change it.

## Loomwork MCP server

Connect `@loomwork-cms/mcp` (`npx -y @loomwork-cms/mcp`, env `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, optional
`LOOMWORK_WRITE_TOKEN` for a development environment) to read the content model (`describe_content_model`),
content and forms, and to create page types and drafts. The `implement_page_type` prompt follows the steps
above. Setup: the README's "AI-assisted development" section.
