# AGENTS.md: Loomwork Nuxt starter

A server-rendered Nuxt 4 site that renders any Loomwork environment. It is schema-driven: it reads page
types and collections (with their fields and `url_pattern`s) from the API and renders anything it has no
dedicated component for with a generic field renderer. Instructions for developers and coding agents
working on a site built from it.

## Commands

```bash
pnpm dev          # http://localhost:4200 (predev builds @loomwork-cms/client inside the monorepo)
pnpm test         # vitest: routing, security, SEO, cache, loader + components against six of the sample sets
pnpm typecheck    # nuxt typecheck
pnpm build && pnpm start
pnpm test:smoke   # against the built server and a running API
```

In the monorepo, prefix with `pnpm --filter @loomwork-cms/starter-nuxt`. Run `pnpm test` and `pnpm typecheck`
after every change.

## Where content is fetched

- `server/utils/loomwork.ts` creates the loader from env vars (`useLoomwork()`), server-only.
- `shared/loomwork/loader.ts` (`createLoader`) does all API calls with `@loomwork-cms/client`: site settings,
  page type and collection schemas, media, pages and items. Responses are cached in memory for 60 seconds,
  stale-while-revalidate (`shared/loomwork/cache.ts`); preview requests skip the cache.
- The rest of `shared/loomwork/` is framework-neutral: `routing.ts` (route table from url patterns),
  `content.ts` (field resolution, generic field views), `seo.ts`, `security.ts` (webhook and preview cookie
  signatures), `types.ts` (the `View` and `Chrome` models).

## How a URL becomes a page

1. `app/pages/[...slug].vue` is the only page. It calls `useFetch('/api/view', { query: { path } })`.
2. `server/api/view.get.ts` runs `useLoomwork().load(path, { preview, page })`, which resolves the path
   through the route table and returns `{ view, chrome }`. `view.kind` is `page`, `item`, `listing`, `blog`,
   `post` or `notfound`.
3. `app/components/ContentView.vue` renders the view by `kind`. A `page` view has `pageType`, `hero`,
   optional `contact` (for `contact-page`), `details` (every other field as a `FieldView` with its `key`, in
   schema order), `sections` and `listings`. Any page type without its own component goes through
   `HeroBlock` + `FieldViews` (the generic fallback).
4. Sections: `app/components/SectionList.vue` maps `section.type` to `app/components/sections/*.vue` in
   `byType` (the 8 core components, the showcase sections, and `pricing_table` and `comparison_table`, listed in
   `LAYOUT_SECTIONS` in `content.ts` so that they keep their `fields`); any other type renders with
   `sections/GenericSection.vue`. A section's id is its `anchor` field, or else its heading as a slug
   (`sectionIds()`), so `/about#careers` finds the "Careers" section.

## Adding a page type and its component

1. Create the type in Loomwork: the `create_page_type` MCP tool (write key) or the Admin UI, with a
   `seo.url_pattern` such as `/events/{slug}`. The loader reads schemas from the API, so the type gets
   routes and the generic rendering without code (after the 60-second cache or a webhook).
2. Add `app/components/pages/EventPage.vue` with props `view: Extract<View, { kind: 'page' }>` and
   `chrome: Chrome` (types from `shared/loomwork/types.ts`). Read `view.hero`, `view.sections`, and fields
   from `view.details` by `key` (media are already `Img`s, references are cards). If you need raw values,
   add them to the page view in `pageView()` in `shared/loomwork/loader.ts` and to `View` in `types.ts`.
3. Register it in `app/components/ContentView.vue`: inside the `view.kind === 'page'` branch, render
   `<EventPage v-if="view.pageType === 'event'" :view="view" :chrome="chrome" />` and keep the existing
   blocks under `v-else`.
4. Test it in `tests/render.test.ts`: push the type and a page onto the pack from `loadPack()` before
   `fakeApi(pack)`, `loader.load('/events/…')`, render `ContentView` and assert on the HTML.

For a custom section layout, add `app/components/sections/MySection.vue` (prop `section: SectionView`,
values in `section.fields`) and register it in `byType` in `SectionList.vue`.

## Preview and revalidation

- Preview: `/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about` (`server/api/preview.get.ts`) sets a
  signed httpOnly cookie; `/api/exit-preview` clears it. Drafts are fetched with `LOOMWORK_PREVIEW_TOKEN`.
- Revalidation: a Loomwork webhook (`page.all`, `post.all`, `collection_item.all`) to `/api/revalidate`
  (`server/api/revalidate.post.ts`), signed with `LOOMWORK_WEBHOOK_SECRET`, purges the content cache and
  Nitro's route cache. `server/middleware/cache-headers.ts` sets CDN cache headers.

## Forms, analytics and demo notices

- Forms: published forms come from `GET /v2/forms/:key/` (`client.forms.get(key)`) and render with
  `@loomwork-cms/forms`; submissions go through the site's own server route, so keys and the Turnstile secret
  stay on the server. See the contact page and the README's forms section.
- Analytics: providers (GA4, Google Tag Manager, PostHog and others) are switched on by env vars and off
  when unset; see `.env.example`.
- `LOOMWORK_DEMO=true` shows the demo notice; leave it unset on a real site.
- Notification banners (spec 061, `shared/loomwork/banners.ts` and `banners.css`): the loader puts the page's banners on
  `chrome.banners` (`activeBanners` by locale-less path and locale) and sets `chrome.bannerScript` when the site has
  any; `app/components/SiteHeader.vue` renders the stack under the demo bar and above the header; `app/pages/[...slug].vue` (`bannerHeadInput`) loads
  `/lw-banners.js` (server/routes/lw-banners.js.ts), which applies dismissals before paint. The cached site settings live no longer
  than `banners_next_change_at` (`SwrCache` `maxAge`), so scheduled banners start and end on time.
- Social links and sharing (spec 062, `shared/loomwork/social.ts`, `social-icons.ts`, `social.css`, identical in every
  starter): the loader puts `socialLinks(site.social)` on `chrome.social` (footer, in the site's own footer column, and
  `social_links` sections without their own links via `SectionContext.social`) and `chrome.share` when
  `site.sharing.enabled_on` covers the view (`posts`, `pages`, `items`, `products` = items of an `og_type: product`
  collection or `/shop/<product>`). `chrome.share.url` is `shareUrl()` (canonical, else SITE_URL/base_url + path), never
  the request's host. `ContentView.vue` renders `shareBarHtml()` after the body; `app/pages/[...slug].vue`
  (`shareHeadInput` in `app/composables/useShare.ts`) loads `/lw-share.js` (`server/routes/lw-share.js.ts`) with `defer`
  only on those pages. `SiteAnalytics.vue` forwards the script's `lw:share` events to `track('share', …)`.
- Image lightbox (`shared/loomwork/lightbox.ts`, started by `app/plugins/lightbox.client.ts`): content images get
  `<LwImage lightbox>` (never inside another link, never heroes, logos, avatars, icons or `alt=""`, except gallery images: `{ gallery: true, caption }` with alt texts
  from a `<field>_alt` list and `galleryCaption()`, one `data-lightbox-group` per gallery), CMS HTML goes
  through `wrapHtmlImages()`. See the README's "Lightbox" section.
- Commerce (spec 057): when the CMS has a catalog (`commerceEnabled`, probed by the loader), `shop()` in
  `shared/loomwork/loader.ts` serves `/shop`, `/shop/<slug>`, `/shop/cart` and `/shop/thanks` as `kind: 'shop'` views
  (markup from `shared/loomwork/commerce-html.ts`, browser controller `commerce-dom.ts`), `chrome.commerce` adds the
  header cart link, and the `/api/commerce/*` routes call the CMS with the read key. Without a catalog `/shop` is
  ordinary content. Keep the cart logic in the shared core; see the README's "Commerce" section.

## Showcase sections and the audio player (spec 059)

- Twelve section types beyond the core eight (`SHOWCASE_SECTIONS` in `shared/loomwork/showcase.ts`): video hero, in-page
  nav, mixes, Spotify/Mixcloud embeds, theme nights, packages, events calendar (JSON-LD, `.ics`), case studies,
  testimonials, press kit, CMS form, social links. Components in `app/components/sections/`, registered in `SectionList.vue`;
  they take `section` and, where needed, `ctx` (`SectionContext`: site name and URL, forms, query).
- The player store and state machine are in `shared/loomwork/player.ts`; the bar (`AudioPlayer.vue`) is mounted once in
  `app/app.vue`, outside `<NuxtPage>`. Don't add another `<audio>` for mixes: dispatch to the store.
- Third-party embeds load only after consent (`embeds` category in `analytics.ts`); keep new embeds behind
  `EmbedFrame.vue` and add the provider to `EMBED_SECTIONS` in `showcase.ts` and `EMBED_NOTES` in `analytics.ts`.
- Keep `shared/loomwork/` identical between the Nuxt and SvelteKit starters (a test checks it; `loader.ts` is the exception).

## Env vars

`LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` (required); `SITE_URL` (recommended); `LOOMWORK_PREVIEW_TOKEN`,
`LOOMWORK_PREVIEW_SECRET` (preview); `LOOMWORK_WEBHOOK_SECRET` (revalidation); `PORT`. `NUXT_LOOMWORK_*`
names work too (runtime config in `nuxt.config.ts`). The full list is in `.env.example`.

## Deployment

`Dockerfile` builds from the repository root (`docker build -f starters/nuxt/Dockerfile .`); the container
listens on 3000. `pnpm build` writes `.output/` (Nitro `node-server` preset); set `NITRO_PRESET` for other
hosts. Outside the monorepo, replace `"@loomwork-cms/client": "workspace:*"` with the published version and
drop the `build:client` scripts.

## Rules

- API keys are read only in `server/` and `shared/loomwork/loader.ts`. Never import the loader into
  `app/` code that runs in the browser; the smoke test scans the build for the write key.
- Don't hard-code content: read it from the API so editors can change it.

## Loomwork MCP server

Connect `@loomwork-cms/mcp` (`npx -y @loomwork-cms/mcp`, env `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, optional
`LOOMWORK_WRITE_TOKEN` for a development environment) to read the content model (`describe_content_model`),
content and forms, and to create page types and drafts. The `implement_page_type` prompt follows the steps
above. Setup: the README's "AI-assisted development" section.
