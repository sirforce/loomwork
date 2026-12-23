# AGENTS.md: Loomwork Next.js starter

A Next.js 16 App Router site (React 19) that renders any Loomwork environment. It is content-model
agnostic: it discovers page types, collections and URLs from the API and renders unknown types from
their fields. Instructions for developers and coding agents working on a site built from it.

## Commands

```bash
pnpm dev          # http://localhost:4100 (predev builds @loomwork-cms/client inside the monorepo)
pnpm test         # vitest: unit tests over six of the sample sets, no API needed
pnpm typecheck    # tsc --noEmit
pnpm build && pnpm start
pnpm test:smoke   # against a running build: SMOKE_BASE_URL=http://localhost:4100 SMOKE_SCAN_DIR=.next
```

In the monorepo, prefix with `pnpm --filter @loomwork-cms/starter-nextjs`. Run `pnpm test` and `pnpm typecheck`
after every change.

## Where content is fetched

- `src/lib/cms.ts` (`server-only`) is the only place that creates `@loomwork-cms/client` clients:
  `publishedClient()` (read key, Next Data Cache, tag `loomwork`, `revalidate: LOOMWORK_REVALIDATE`) and
  `previewClient()` (write key, `preview: true`, `cache: 'no-store'`, only while draft mode is on).
  `getPage`, `getPost`, `getPosts`, `getCollection`, `getIndex` and `getText` wrap them.
- `src/lib/config.ts` reads every env var. Nothing is `NEXT_PUBLIC_`: keys never reach the browser.
- `src/lib/loomwork/` is framework-neutral (shared with the Astro starter): `site-index.ts` discovers the
  content model, `routing.ts` maps paths to routes, `content.ts` and `page-model.ts` build view models,
  `seo.ts` and `site.ts` hold SEO, feeds, redirects and webhook helpers.

## How a URL becomes a page

1. `src/proxy.ts` applies CMS redirects and rewrites default-locale URLs into `src/app/[lang]/…`.
2. `src/app/[lang]/[[...path]]/page.tsx` loads the site index, calls `resolveRoute(index, path)`
   (`src/lib/loomwork/routing.ts`) and gets a `Route`: `page`, `post`, `blog`, `item`, `collection` or `faq`.
   URLs come from each item's resolved `seo.url` (its type's `url_pattern`).
3. `buildPageModel(index, route, ds)` (`src/lib/loomwork/page-model.ts`) turns the route into a `PageModel`
   with a `view`. For pages: `contact-page` → `contact`; `home`, `landing-page` or any page with a
   `sections` field → `landing`; every other page type → `detail` (generic, field by field via `detailView`).
4. `src/components/PageRenderer.tsx` switches on `model.view` and renders the matching component from
   `src/components/Views.tsx`. Sections (`component_picker` entries) render in `src/components/Sections.tsx`:
   the 8 core components have layouts; any other is `type: 'generic'` with `component` set to its key and
   is rendered from its fields by `src/components/Fields.tsx`.

## Adding a page type and its component

1. Create the type in Loomwork: the `create_page_type` MCP tool (write key) or the Admin UI. Give it a
   `seo.url_pattern` such as `/events/{slug}` and publish at least one page. Discovery finds types in use;
   list it in `LOOMWORK_PAGE_TYPES` if it has no published pages yet. It already renders as a `detail` view.
2. In `src/lib/loomwork/page-model.ts`, add a variant to `PageModel` (e.g. `{ view: 'event'; event: EventView }`)
   and, in `buildPageModel` under `case 'page'`, return it when `page.page_type === 'event'`. Put the branch
   before the landing check. Build the view from `page.fields` with the helpers in `content.ts`
   (`img`, `href`, `formatDate`, `describeFields`, `sectionsOf`, `heroView`).
3. Add the component (e.g. `EventPage` in `src/components/Views.tsx` or its own file) and a `case 'event'`
   in `Body` in `src/components/PageRenderer.tsx`.
4. Test it in `tests/unit/`: call `buildPageModel` with a `DataSource` whose `page()` returns your fields
   and render `<PageRenderer model={…} />` with `renderToStaticMarkup`, as `tests/unit/samples.test.tsx` does.
5. Inside the monorepo, `src/lib/loomwork/` must stay identical to `starters/astro/src/lib/loomwork/`
   (the Astro starter's `shared-core` test checks it). In your own copy you can change it freely.

Motion sections (parallax hero, pinned sequence, exploded view, image sequence, counters, story band, colour
switcher, feature spotlight; spec 059) are typed views in `motion.ts`, rendered from `motion-html.ts` by
`components/Motion.tsx` (a client component that mounts `motion-dom.ts`); see the README's "Motion sections". Keep
anything that moves inside `prefers-reduced-motion: no-preference`, and keep the content readable without JavaScript.

For a custom section layout, branch on `section.component` for generic sections in `Sections.tsx`, or add
a typed case to `sectionView` in `content.ts`.

## Preview and revalidation

- Preview: `/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about` (`src/app/api/preview/route.ts`)
  turns on draft mode; `/api/exit-preview` turns it off. Drafts are fetched with `LOOMWORK_PREVIEW_TOKEN`.
- Revalidation: a Loomwork webhook (`page.all`, `post.all`, `collection_item.all`) to `/api/revalidate`
  (`src/app/api/revalidate/route.ts`), signed with `LOOMWORK_WEBHOOK_SECRET`. It expires the `loomwork`
  tag and revalidates the affected paths.

## Forms, analytics and demo notices

- Forms: published forms come from `GET /v2/forms/:key/` (`client.forms.get(key)`) and render with
  `@loomwork-cms/forms`; submissions go through the site's own server route, so keys and the Turnstile secret
  stay on the server. See the contact page and the README's forms section.
- Analytics: providers (GA4, Google Tag Manager, PostHog and others) are switched on by env vars and off
  when unset; see `.env.example`.
- Notification banners (spec 061, `src/lib/loomwork/banners.ts` and `banners.css`): `chrome()` puts the page's banners
  on `chrome.banners` (`activeBanners` by locale-less path and locale); `Banners` in `src/components/Layout.tsx`
  renders the stack under the demo bar and above the header. The root layout loads `/lw-banners.js`
  (`src/app/lw-banners.js/route.ts`) when the site has banners; it applies dismissals before paint. The site index
  refetches settings older than `banners_next_change_at`.
- Social links and sharing (spec 062, `src/lib/loomwork/social.ts`, `social-icons.ts`, `social.css`): `chrome()`
  puts the cleaned `site.social` on `chrome.social`, listed by `Footer` under the name and summary (not in `Credits`
  or the demo panel). The `social_links` section (`heading`, `intro`, `anchor`, `links` of `network`/`platform`,
  `label`, `url`) renders its own list or the site's. `buildPageModel` sets `model.share` (the canonical URL via
  `shareUrl`, never the request host) on posts, and on pages and collection items (`products` for the products
  collection) when `site.sharing.enabled_on` includes them; `/shop/<slug>` likewise. `ShareBar` renders it after the
  post body, or after the content. The root layout loads `/lw-share.js` (`src/app/lw-share.js/route.ts`) with
  `defer` site-wide whenever the site shares any page kind (client-side navigation keeps the layout; the script
  picks up bars added later) and it reports `share` through `window.loomwork.track`. Post heads get `article:section`
  and `article:tag` through `toMetadata`; product heads get `og:type=product` and `product:price:*` from
  `<ProductMeta>` (React hoists it into `<head>`), since Next's metadata has no product type.
- `LOOMWORK_DEMO=true` shows the demo notice; leave it unset on a real site.
- Commerce (spec 057): when `GET /v2/commerce/products/` returns products, `index.commerce` is set, "Shop" joins
  the navigation and `src/app/[lang]/shop/[[...rest]]/page.tsx` serves `/shop`, `/shop/<slug>`, `/shop/cart` and
  `/shop/thanks` (otherwise it renders the CMS content at those URLs). Markup and browser logic are in the shared
  core (`commerce.ts`, `commerce-html.ts`, `commerce-dom.ts`); `/api/commerce/*` forward to the CMS with the read
  key. On demo sites checkout buttons render only when the CMS reports `test_mode`. See the README's Commerce section.

## Env vars

`LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, `SITE_URL` (required); `LOOMWORK_PREVIEW_TOKEN`,
`LOOMWORK_PREVIEW_SECRET` (preview); `LOOMWORK_WEBHOOK_SECRET` (revalidation); `LOOMWORK_REVALIDATE`,
`LOOMWORK_MEDIA_ORIGINS`, `LOOMWORK_ALLOW_LOCAL_IMAGES`, `LOOMWORK_PAGE_TYPES`, `LOOMWORK_COLLECTIONS`,
`LOOMWORK_PRERENDER`. The full list with comments is in `.env.example`.

## Deployment

`Dockerfile` builds from the repository root (`docker build -f starters/nextjs/Dockerfile .`) and runs the
standalone server on port 4100. Vercel and Netlify work with the root directory set to the starter. Outside
the monorepo, replace `"@loomwork-cms/client": "workspace:*"` with the published version.

## Rules

- Never import `src/lib/cms.ts` or `src/lib/config.ts` into a client component; the write key must stay on
  the server (the smoke test scans the build for it).
- Don't hard-code content: read it from the API so editors can change it.

## Loomwork MCP server

Connect `@loomwork-cms/mcp` (`npx -y @loomwork-cms/mcp`, env `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, optional
`LOOMWORK_WRITE_TOKEN` for a development environment) to read the content model (`describe_content_model`),
content and forms, and to create page types and drafts. The `implement_page_type` prompt follows the steps
above. Setup: the README's "AI-assisted development" section.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
