# AGENTS.md: Loomwork SvelteKit starter

A server-rendered SvelteKit 3 site (Svelte 5, `adapter-node`) that renders any Loomwork environment. It is
schema-driven: it reads page types and collections (with their fields and `url_pattern`s) from the API and
renders anything it has no dedicated component for with a generic field renderer. Instructions for
developers and coding agents working on a site built from it.

## Commands

```bash
pnpm dev          # http://localhost:4201 (predev builds @loomwork-cms/client inside the monorepo)
pnpm test         # vitest: routing, security, SEO, cache, loader + components against six of the sample sets
pnpm check        # svelte-kit sync && svelte-check (also: pnpm typecheck)
pnpm build && pnpm start
pnpm test:smoke   # against the built server and a running API
```

In the monorepo, prefix with `pnpm --filter @loomwork-cms/starter-sveltekit`. Run `pnpm test` and `pnpm check`
after every change. `#lib` (the `imports` map in `package.json`) points at `src/lib`.

## Where content is fetched

- `src/env.ts` declares the env vars (all private, `$app/env/private`).
- `src/lib/server/loomwork/index.ts` creates the loader (`loomwork()`) and exposes `settings()`;
  `src/lib/server/loomwork/loader.ts` (`createLoader`) does all API calls with `@loomwork-cms/client`: site
  settings, page type and collection schemas, media, pages and items. Responses are cached in memory for
  60 seconds, stale-while-revalidate (`src/lib/loomwork/cache.ts`); preview requests skip the cache.
- `src/lib/loomwork/` is framework-neutral: `routing.ts` (route table from url patterns), `content.ts`
  (field resolution, generic field views), `seo.ts`, `security.ts`, `types.ts` (the `View` and `Chrome` models).

## How a URL becomes a page

1. `src/hooks.server.ts` applies CMS redirects, verifies the preview cookie (`locals.preview`) and sets
   cache headers.
2. `src/routes/[...path]/+page.server.ts` runs `loomwork().load(url.pathname, { preview, page })`, which
   resolves the path through the route table and returns `{ view, chrome }`. `view.kind` is `page`, `item`,
   `listing`, `blog`, `post` or `notfound` (→ 404).
3. `src/routes/[...path]/+page.svelte` renders `SeoHead`, the header and footer, and
   `src/lib/components/ContentView.svelte`, which renders the view by `kind`. A `page` view has `pageType`,
   `hero`, optional `contact` (for `contact-page`), `details` (every other field as a `FieldView` with its
   `key`, in schema order), `sections` and `listings`. Any page type without its own component goes through
   `HeroBlock` + `FieldViews` (the generic fallback).
4. Sections: `src/lib/components/SectionList.svelte` maps `section.type` to
   `src/lib/components/sections/*.svelte` in `byType` (the 8 core components, the showcase sections, and
   `pricing_table` and `comparison_table`, listed in `LAYOUT_SECTIONS` in `content.ts` so that they keep their
   `fields`); any other type renders with `sections/GenericSection.svelte`. A section's id is its `anchor` field, or
   else its heading as a slug (`sectionIds()`), so `/about#careers` finds the "Careers" section.

## Adding a page type and its component

1. Create the type in Loomwork: the `create_page_type` MCP tool (write key) or the Admin UI, with a
   `seo.url_pattern` such as `/events/{slug}`. The loader reads schemas from the API, so the type gets
   routes and the generic rendering without code (after the 60-second cache or a webhook).
2. Add `src/lib/components/pages/EventPage.svelte` with props `view: Extract<View, { kind: 'page' }>` and
   `chrome: Chrome` (types from `#lib/loomwork/types`). Read `view.hero`, `view.sections`, and fields from
   `view.details` by `key` (media are already `Img`s, references are cards). If you need raw values, add
   them to the page view in `pageView()` in `src/lib/server/loomwork/loader.ts` and to `View` in `types.ts`.
3. Register it in `src/lib/components/ContentView.svelte`: inside `{#if view.kind === 'page'}`, render
   `<EventPage {view} {chrome} />` when `view.pageType === 'event'` and keep the existing blocks in `{:else}`.
4. Test it in `tests/render.test.ts`: push the type and a page onto the pack from `loadPack()` before
   `fakeApi(pack)`, `loader.load('/events/…')`, render `ContentView` with `render()` from `svelte/server`
   and assert on the HTML.

For a custom section layout, add `src/lib/components/sections/MySection.svelte` (prop `section: SectionView`,
values in `section.fields`) and register it in `byType` in `SectionList.svelte`.

## Preview and revalidation

- Preview: `/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about` (`src/routes/api/preview/+server.ts`)
  sets a signed httpOnly cookie; `/api/exit-preview` clears it. Drafts are fetched with `LOOMWORK_PREVIEW_TOKEN`.
- Revalidation: a Loomwork webhook (`page.all`, `post.all`, `collection_item.all`) to `/api/revalidate`
  (`src/routes/api/revalidate/+server.ts`), signed with `LOOMWORK_WEBHOOK_SECRET`, purges the content cache.

## Forms, analytics and demo notices

- Forms: published forms come from `GET /v2/forms/:key/` (`client.forms.get(key)`) and render with
  `@loomwork-cms/forms`; submissions go through the site's own server route, so keys and the Turnstile secret
  stay on the server. See the contact page and the README's forms section.
- Analytics: providers (GA4, Google Tag Manager, PostHog and others) are switched on by env vars and off
  when unset; see `.env.example`.
- `LOOMWORK_DEMO=true` shows the demo notice; leave it unset on a real site.
- Notification banners (spec 061, `src/lib/loomwork/banners.ts` and `banners.css`): the loader puts the page's banners on
  `chrome.banners` (`activeBanners` by locale-less path and locale) and sets `chrome.bannerScript` when the site has
  any; `src/lib/components/SiteHeader.svelte` renders the stack under the demo bar and above the header; `SiteHeader.svelte` (`<svelte:head>`) loads
  `/lw-banners.js` (src/routes/lw-banners.js/+server.ts), which applies dismissals before paint. The cached site settings live no longer
  than `banners_next_change_at` (`SwrCache` `maxAge`), so scheduled banners start and end on time.
- Social links and sharing (spec 062, `src/lib/loomwork/social.ts`, `social-icons.ts`, `social.css`, identical in every
  starter): the loader puts `socialLinks(site.social)` on `chrome.social` (footer, in the site's own footer column, and
  `social_links` sections without their own links via `SectionContext.social`) and `chrome.share` when
  `site.sharing.enabled_on` covers the view (`posts`, `pages`, `items`, `products` = items of an `og_type: product`
  collection or `/shop/<product>`). `chrome.share.url` is `shareUrl()` (canonical, else SITE_URL/base_url + path), never
  the request's host. `ContentView.svelte` renders `shareBarHtml()` after the body and, in `<svelte:head>`, loads
  `/lw-share.js` (`src/routes/lw-share.js/+server.ts`, prerendered) with `defer` only on those pages. The root layout
  forwards the script's `lw:share` events to `track('share', …)`.
- Image lightbox (`src/lib/loomwork/lightbox.ts`, started in `src/routes/+layout.svelte`): content images get
  `<LwImage lightbox>` (never inside another link, never heroes, logos, avatars, icons or `alt=""`, except gallery images: `{ gallery: true, caption }` with alt texts
  from a `<field>_alt` list and `galleryCaption()`, one `data-lightbox-group` per gallery), CMS HTML goes
  through `wrapHtmlImages()`. See the README's "Lightbox" section.
- Commerce (spec 057): when the CMS has a catalog (`commerceEnabled`, probed by the loader), `shop()` in
  `src/lib/server/loomwork/loader.ts` serves `/shop`, `/shop/<slug>`, `/shop/cart` and `/shop/thanks` as `kind: 'shop'` views
  (markup from `src/lib/loomwork/commerce-html.ts`, browser controller `commerce-dom.ts`), `chrome.commerce` adds the
  header cart link, and the `/api/commerce/*` routes call the CMS with the read key. Without a catalog `/shop` is
  ordinary content. Keep the cart logic in the shared core; see the README's "Commerce" section.

## Showcase sections and the audio player (spec 059)

- Twelve section types beyond the core eight (`SHOWCASE_SECTIONS` in `src/lib/loomwork/showcase.ts`): video hero, in-page
  nav, mixes, Spotify/Mixcloud embeds, theme nights, packages, events calendar (JSON-LD, `.ics`), case studies,
  testimonials, press kit, CMS form, social links. Components in `src/lib/components/sections/`, registered in `SectionList.svelte`;
  they take `section` and, where needed, `ctx` (`SectionContext`: site name and URL, forms, query).
- The player store and state machine are in `src/lib/loomwork/player.ts`; the bar (`AudioPlayer.svelte`) is mounted once in
  the root layout (`src/routes/+layout.svelte`). Don't add another `<audio>` for mixes: dispatch to the store.
- Third-party embeds load only after consent (`embeds` category in `analytics.ts`); keep new embeds behind
  `EmbedFrame.svelte` and add the provider to `EMBED_SECTIONS` in `showcase.ts` and `EMBED_NOTES` in `analytics.ts`.
- Keep `src/lib/loomwork/` identical between the Nuxt and SvelteKit starters (a test checks it; `loader.ts` is the exception).

## Env vars

`LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` (required); `SITE_URL`; `LOOMWORK_PREVIEW_TOKEN`,
`LOOMWORK_PREVIEW_SECRET` (preview); `LOOMWORK_WEBHOOK_SECRET` (revalidation); `PORT`. New variables must be
declared in `src/env.ts`. The full list is in `.env.example`.

## Deployment

`Dockerfile` builds from the repository root (`docker build -f starters/sveltekit/Dockerfile .`); the
container listens on 3000. `pnpm build` writes a standalone server to `build/` (`node build`). For Vercel,
Netlify or Cloudflare, swap the adapter in `vite.config.ts`. Outside the monorepo, replace
`"@loomwork-cms/client": "workspace:*"` with the published version and drop the `build:client` scripts.

## Rules

- API keys are read only in `src/lib/server/` (server-only modules). Never import them into components;
  the smoke test scans the build for the write key.
- Don't hard-code content: read it from the API so editors can change it.

## Loomwork MCP server

Connect `@loomwork-cms/mcp` (`npx -y @loomwork-cms/mcp`, env `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, optional
`LOOMWORK_WRITE_TOKEN` for a development environment) to read the content model (`describe_content_model`),
content and forms, and to create page types and drafts. The `implement_page_type` prompt follows the steps
above. Setup: the README's "AI-assisted development" section.
