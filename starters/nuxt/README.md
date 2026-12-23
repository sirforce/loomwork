# Loomwork starter: Nuxt

A server-rendered [Nuxt 4](https://nuxt.com) site for Loomwork content. It reads its routes, page
layouts and `<head>` from the CMS, so it renders any Loomwork environment without code changes,
including the sample sets in `samples/` (its tests cover six of them).

- **Schema-driven.** Page types and collections come from the API with their fields and
  `schema.seo.url_pattern`. The home page, landing pages, contact page, the eight core section
  components (`rich_text`, `feature_grid`, `image_text`, `gallery`, `stats`, `quote`, `cta_banner`,
  `faq_list`), FAQ pages, the blog, posts and authors have their own components. Everything else
  (other page types, other sections, collection items) goes through a generic renderer that knows
  every field type: text, rich text, numbers, dates, dropdowns, booleans, media, references,
  repeaters, components and component pickers.
- **SEO from the API.** `<head>` comes entirely from each item's resolved `seo` block (title, meta,
  canonical, robots, Open Graph, X card, hreflang alternates, JSON-LD) through `headTags()` from
  `@loomwork-cms/client` and `useHead`. Routes without an item of their own (blog archives, generated
  indexes) build their block from `GET /v2/seo/site/`.
- **Text outputs.** `/robots.txt`, `/sitemap.xml`, `/sitemaps/*.xml`, `/llms.txt`, `/llms-full.txt`
  and `/rss.xml` are proxied from the API, with the CMS `base_url` replaced by `SITE_URL`.
- **Redirects** from Settings → Redirects, applied in server middleware (301/302/307/308, and 410 Gone).
- **Draft preview** with a signed cookie; the write key stays on the server.
- **Revalidation** from a signed webhook.
- **Localized routes** (`/fr/...`) for every locale in the site settings, with a language switcher.
- Responsive images with width, height and alt text, lazy-loaded below the fold. Light and dark mode
  follow the system setting. No UI framework: one small stylesheet (`app/assets/site.css`).

## Quick start

Needs Node 22 or later, pnpm and, for the demo stack, Docker.

```bash
# 1. At the repository root: install, then start the demo stack with a sample set (needs Docker)
pnpm install
pnpm demo ember-and-oak   # API http://localhost:3960, Admin UI http://localhost:3961; writes the keys to .env.demo

# 2. Give the starter its settings: it reads starters/nuxt/.env, not .env.demo
cp starters/nuxt/.env.example starters/nuxt/.env
#    Open .env.demo and paste its LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN into starters/nuxt/.env.
#    LOOMWORK_API_URL is already http://localhost:3960 there.

# 3. Run it
pnpm --filter @loomwork-cms/starter-nuxt dev   # http://localhost:4200

# Production build
pnpm --filter @loomwork-cms/starter-nuxt build && pnpm --filter @loomwork-cms/starter-nuxt start
```

`pnpm dev` and `pnpm build` build `@loomwork-cms/client` and `@loomwork-cms/forms` from `packages/` first.

## Environment

| Variable | Required | What it does |
|----------|----------|--------------|
| `LOOMWORK_API_URL` | yes | The Loomwork API, e.g. `https://cms.example.com` |
| `LOOMWORK_READ_TOKEN` | yes | An environment **read** key (published content) |
| `LOOMWORK_PREVIEW_TOKEN` | for preview | A **write** key, used only on the server for drafts. Never expose it |
| `LOOMWORK_PREVIEW_SECRET` | for preview | Shared secret for the preview link |
| `LOOMWORK_WEBHOOK_SECRET` | for revalidation | The secret set on the Loomwork webhook |
| `SITE_URL` | recommended | This site's public URL. Replaces the CMS `base_url` in canonicals, sitemaps and llms.txt |
| `LOOMWORK_DEMO` | no | `true` on a demo site: the yellow demo bar and "SAMPLE SITE" badge, inline "Fictitious" notices, "(Loomwork demo)" titles, buy/book buttons lead to `/demo` |
| `LOOMWORK_FORM_FILES` | no | What a form's file fields do. `upload` (the default): the chosen file is uploaded through this site's own route and attached to the entry. `demo`: a real file picker whose file never leaves the browser. `off`: a note in place of the picker. A demo site (`LOOMWORK_DEMO=true`) defaults to `off`, so a public demonstration takes no files unless you set `upload`. In `demo` and `off` a required file field stops the form, and the upload route answers 404 |
| `LOOMWORK_DEMO_FILES` | no | `true` means `LOOMWORK_FORM_FILES=demo`, whatever that variable says (kept from before the switch existed): a form's file fields show a real file picker, for demonstration. The chosen file never leaves the browser and nothing is sent for the field; a required file field still stops the form. Not tied to `LOOMWORK_DEMO` |
| `LOOMWORK_DEMO_LINKS` | no | Demo sites: the footer's "More demos" list, `Label\|https://url` pairs separated by commas. Unset: the seven Loomwork showcase demos, without this site (matched by `SITE_URL`) |
| `TURNSTILE_SITE_KEY` | no | Cloudflare Turnstile site key (public) for forms. The secret key goes on the CMS API |
| `LOOMWORK_SITE_ID` | no | A `site` property on every analytics event (e.g. `restaurant`); demos also leave the demo with this subdomain out of "More demos" |
| `POSTHOG_KEY`, `POSTHOG_HOST` | no | PostHog, cookieless (host defaults to `https://us.i.posthog.com`) |
| `PLAUSIBLE_DOMAIN`, `PLAUSIBLE_SRC` | no | Plausible, cookieless (`PLAUSIBLE_SRC` for self-hosted) |
| `GA4_MEASUREMENT_ID` | no | Google Analytics 4 (`G-…`); loads only after cookie consent |
| `GTM_CONTAINER_ID` | no | Google Tag Manager (`GTM-…`); loads only after cookie consent |
| `LOOMWORK_API_INTERNAL_URL` | no | The API's private address for server-to-server calls at run time (builds still use `LOOMWORK_API_URL`). Lets the API tell your site's server from other callers |
| `LOOMWORK_ADMIN_ORIGIN` | no | The Admin UI's origin, allowed to show this site in its preview frame (CSP `frame-ancestors`), e.g. `https://cms.example.com` |
| `LOOMWORK_MEDIA_ORIGIN` | no | The origin media is served from, when it is not the API's: added to the CSP `connect-src` (images over `https:` are allowed already). Nuxt also reads `AZURE_STORAGE_PUBLIC_URL` (the CMS server's name for it) when this is unset: a legacy fallback, prefer `LOOMWORK_MEDIA_ORIGIN` |
| `LOOMWORK_REDIRECT_HOSTS` | no | Comma-separated hosts that redirects managed in Loomwork may send visitors to. Without it only paths on this site are followed |
| `LOOMWORK_TRUSTED_PROXY_HOPS` | no | How many reverse proxies add to `X-Forwarded-For` in front of this site (default 1). Used to find the visitor's IP for the per-visitor limits on forms and commerce |
| `LOOMWORK_TRUST_CF_CONNECTING_IP` | no | `true` only behind Cloudflare: take the visitor's IP from `CF-Connecting-IP` (default off) |
| `KEEP_ALIVE_TIMEOUT` | no | Milliseconds the server keeps an idle connection open (default 65000 in the Docker image, longer than the proxy in front; read by `scripts/keep-alive.cjs`, which the Docker image preloads) |
| `PORT` | no | Server port for `pnpm start` (default 4200) |

The `LOOMWORK_*` values are read at runtime on the server only. The launch variables (demo mode, Turnstile and
analytics) are read from the environment on each request (`shared/loomwork/site.ts`, `publicSiteConfig`), and only
their public values reach the browser. `NUXT_LOOMWORK_API_URL` and the
other `NUXT_LOOMWORK_*` names work too (Nuxt runtime config), which is handy on hosts that only
pass `NUXT_` variables.

## Forms, privacy and demo mode

**Forms.** `/contact` renders the CMS form `contact` (`client.forms.getOrNull('contact')`), and `/forms/<key>` renders
any published form (Harbor Table's `catering-inquiry` is linked from its events and private dining pages when it exists).
`LoomworkForm` renders it with the shared engine `@loomwork-cms/forms`: one page or step by step with progress, Back and
Next (Enter continues), conditional fields, jump rules, calculations, hidden fields from the query string, native
accessible controls for every field type, errors linked with `aria-describedby` and focus on the first error. The
ending comes from the API's response and replaces the form: its title, then its rich text when it has some (otherwise
its plain message), then its button; an ending with a redirect URL sends the respondent there instead. The rich text
is cleaned once more on this site (`sanitizeEndingHtml` in `shared/loomwork/sanitize.ts`: text formatting, links, lists, two
heading levels and quotes only) and the button must lead to an http(s) address or a path of the site. Where the
rich text is put on the page, `LoomworkForm` passes it through `sanitizeEndingBody` of `@loomwork-cms/forms` again (the
allowlist the API uses) and renders its `h3`/`h4` as `h4`/`h5`, under the ending's `h3` title (`endingBodyHtml` in
`forms.ts`). An ending can belong on a page of the site (`ending.page` in the API's response): the form then keeps the
rendered ending (title, rich text, button; no answers) in `sessionStorage` and goes to that page, where it is shown once as a
status panel at the top of the content and removed from storage as it is read (`form-result.ts` and `form-result-dom.ts` in
`shared/loomwork`; the client plugin `app/plugins/form-result.client.ts` starts it on every page and fetches the reader only when a result is
waiting). The server never renders a result, so cached pages stay as they are; without session storage the ending is shown
in place with a "Continue to …" link to the page. Without
JavaScript the same ending shows after the post. The browser posts to this site's own route (`/api/forms/<key>/submit`, `server/api/forms/[key]/submit.post.ts`), which calls
`client.forms.submit()` with the server-held key, so no key reaches the browser; `422` field errors map back to fields,
and `403 TURNSTILE_FAILED`, `409 FORM_CLOSED` and `429` become friendly messages. `view` and `start` funnel events go
through `/api/forms/<key>/events`. With `TURNSTILE_SITE_KEY` set, the Turnstile widget loads on the last step (the script is never
loaded otherwise). The hidden `website` field is a honeypot passed through to the API. When the CMS has no published
`contact` form, a built-in one (name, email, topic, message) is sent with the plain contact body instead.

**File fields.** With `LOOMWORK_FORM_FILES=upload` (the default; see the table above) a file field is a file input.
Choosing a file uploads it at once to this site's own route, `POST /api/forms/<key>/files?field=<field key>`
(`server/api/forms/[key]/files.post.ts`), which passes that one file on with `client.forms.uploadFile()`, the server-held key and
the visitor's address, and answers `{ id, name, size, type, url }`: that object is the field's answer. The field
shows the file's name and size, progress while it travels (`XMLHttpRequest`, the only upload progress every browser
has), "Remove", and any refusal at the field; Send waits for an upload in flight. A file over 10 MB or of a type
outside the field's `accept` is refused in the browser before anything is sent; the API's check of the content is the
one that counts. The upload's address is an answer, never a link on the page. Without JavaScript the form posts as
multipart: the server uploads the file first, carries the upload in the signed result cookie and in a signed hidden
field (`_lw_files`, never in the state the browser writes), and a step shown again says "Attached: <name>" and lets
the visitor replace it.

The upload route is a public endpoint that takes bytes, so it is bounded: same-origin only; one file, in the part
named `file`; nothing but that file and the field key is sent on; a `Content-Length` over 10 MB (+64 KB) is refused
before the body is read, and the read stops at the cap when the length was not declared. A form post without
JavaScript is read the same way, up to 256 KB plus 10 MB per file field of the form. Nitro sets no body limit of its own, so these are the only limits inside the app: a proxy in front (for example nginx `client_max_body_size 11m`) refuses oversized requests before they reach Node. The API allows 20 uploads per
visitor per 10 minutes, counted on the visitor's address, which the site forwards. Files uploaded and never
submitted stay in the CMS's storage until its retention removes them; where files come from the public, run a virus
scanner on that storage.

**Pages every site has.** If the CMS has no page at these paths, the starter adds them: `/contact`, `/privacy` (what is
collected, generated from the providers and features that are actually enabled, what isn't, retention and the contact
address), `/demo` (demo sites only) and `/forms/<key>`. They live in `shared/loomwork/site.ts`; edit the privacy text there for
your own site.

**Footer.** Every page links to Built with Loomwork, the source code (AGPL-3.0), Made by Brent Ferree, Contact and
Privacy (`footerLinks()` in `shared/loomwork/demo.ts`).

**Demo mode** (`LOOMWORK_DEMO=true`, used by the live demos): a compact demo bar across the top of every page (signal
yellow `#FFD60A`, near-black text, a striped edge, `role="note"`, not dismissible) reads "DEMO · <site> is a fictional
business. Nothing here is real or for sale. · Built with Loomwork →"; a small fixed "SAMPLE SITE" pill sits in the
bottom-left corner (after the main content in tab order, hidden in print); the footer adds the demo gallery
(www.loomwork.link/demos/) and a "More demos" list (`LOOMWORK_DEMO_LINKS`, or the showcase demos). Both use Loomwork's
demo colours whatever the sample's design (`.demo-bar` and `.sample-badge` in the stylesheet);
prices, menus, plans, bookings, events and jobs carry "Fictitious, for demonstration only"; links to the made-up
business's own site or app (reserved `.example` addresses), and buy, book and sign-up buttons, lead to `/demo`; page
titles end "(Loomwork demo)" and the organization JSON-LD says it is a fictitious demo business. The contact page says
messages go to the Loomwork team.

## Analytics

Each provider turns on only when its variable is set; with none set, no analytics code loads at all.

```bash
# PostHog, cookieless mode (cookieless_mode: 'always', person_profiles: 'identified_only', SPA page views)
# The PostHog project needs Settings → Web analytics → Cookieless tracking on, or PostHog drops the events.
POSTHOG_KEY=phc_xxxxxxxx
POSTHOG_HOST=https://eu.i.posthog.com      # optional

# Plausible, cookieless
PLAUSIBLE_DOMAIN=www.example.com
PLAUSIBLE_SRC=https://stats.example.com/js/script.js   # optional, self-hosted

# Google Analytics 4 (gtag.js) and Google Tag Manager: these set cookies
GA4_MEASUREMENT_ID=G-XXXXXXXXXX
GTM_CONTAINER_ID=GTM-XXXXXXX

LOOMWORK_SITE_ID=my-site                    # a `site` property on every event
```

- **Consent.** GA4 and GTM set cookies, so with either one on, the page carries Google Consent Mode v2 defaults
  (`ad_storage`, `analytics_storage`, `ad_user_data` and `ad_personalization` all `denied`) and a cookie banner (Accept or
  Reject, remembered in the first-party `lw_consent` cookie, reopened from "Cookie settings" in the footer). Their
  scripts load only after Accept. PostHog and Plausible store nothing on the device and need no banner.
- **Page views** on client-side navigation: PostHog and Plausible follow history changes themselves; GA4 gets a
  `page_view` event and GTM a `page_view` push to `dataLayer`.
- **Events.** `track(event, props)` from `shared/loomwork/analytics-browser.ts` sends to every enabled provider. Forms send
  `form_view`, `form_start` and `form_submit` with `{ form: key }`.
- **Privacy page.** `/privacy` lists only the providers that are enabled.
- **Adding a provider** takes one file, `shared/loomwork/analytics.ts`: add its settings to `AnalyticsConfig` and
  `analyticsConfig()`, its scripts to `analyticsHead()` (gated on consent if it sets cookies), a sink to `sinksFor()`
  and a privacy line to `analyticsProviders()`. Script ids and keys are validated, so environment values never become
  raw HTML. The Vue side is `app/components/SiteAnalytics.vue`.

## Commerce

When the CMS has a commerce catalog (spec 057), the site becomes a shop. Nothing to configure here: no new
environment variables, the read key you already have is enough.

**In Loomwork:** install the "Commerce catalog" template (Admin UI, or a sample set that includes it), add products
and variants (prices in minor units, one currency per cart), and under **Admin UI → Settings → Commerce** enable
Stripe, PayPal, Shopify and/or Amazon Pay, each in test or live mode, with their credentials. The site detects the
catalog from `GET /v2/commerce/products/` (with the read key, cached like the rest of the content) and then shows
"Shop" in the navigation and a cart link with a count badge in the header. Without a catalog, `/shop` URLs keep
rendering whatever content the CMS has there (the Ember & Oak sample has a `/shop` page and products at
`/shop/<slug>`).

| Route | What |
|---|---|
| `/shop` | Listing with a category filter (`?category=`; categories from the `product_categories` collection, or from the products) and pagination (`?page=`) |
| `/shop/<slug>` | Product: gallery, variant picker (options → variant, price, compare-at price, availability), quantity, add to cart, related products, `Product` + `Offer` JSON-LD per variant; `?sku=` preselects a variant |
| `/shop/cart` | The cart (noindex): quantities, removal, problems (unknown, archived, out of stock, quantity, mixed currency), subtotal, one checkout button per enabled provider |
| `/shop/thanks` | Order status (noindex): polls until paid or failed, then empties the cart |
| `/api/commerce/quote`, `checkout`, `paypal-capture`, `order-status` | The site's own routes; they call `/v2/commerce/…` with the server-held read key (bodies up to 20 kB, never cached) |

- **Cart:** kept in the browser's `localStorage` (`loomwork_cart`; strictly functional, and listed on the privacy
  page along with the payment providers). Every change is re-priced by the CMS (`POST /v2/commerce/quote/`); prices
  from the browser are never trusted.
- **Checkout:** happens on the provider's hosted page, so card data never touches the site. Stripe and Shopify
  redirect; PayPal's JS SDK and Amazon Pay's `checkout.js` are loaded from the providers only after the visitor
  chooses them (PayPal captures through `/api/commerce/paypal-capture`). Success returns to `/shop/thanks`, cancel to
  `/shop/cart`, both on `SITE_URL`.
- **Test mode and demos:** when the CMS reports `test_mode`, the cart shows each provider's test instructions (Stripe
  card 4242 4242 4242 4242 with any future date and CVC; PayPal and Amazon Pay sandbox buyers; Shopify development
  store test payments). With `LOOMWORK_DEMO=true` a demo store notice is shown, buy buttons that link to `/shop`
  stay on the shop instead of going to `/demo`, and checkout buttons only render (and the checkout route only works)
  while the CMS is in test mode, so a demo can never take a real payment.
- **Analytics:** `view_item`, `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout` and `purchase` go to
  every enabled provider: GA4 ecommerce events and parameters, the same under `ecommerce` for Google Tag Manager
  (after an `{ ecommerce: null }` reset), PostHog's ecommerce names (Product Added, Order Completed, …) and Plausible
  events with revenue on purchases.
- **Content Security Policy:** this starter sends none by default. If you add one, Stripe and Shopify need nothing
  (they redirect); PayPal needs `www.paypal.com` and `www.sandbox.paypal.com` (script, frame, connect) and
  `www.paypalobjects.com` (img); Amazon Pay needs `static-na|eu|fe.payments-amazon.com`. `commerceCspSources()` in
  `shared/loomwork/commerce.ts` lists them.

The logic lives in the shared core (`shared/loomwork/commerce.ts`, `commerce-html.ts`, `commerce-dom.ts`, and `shop()` in
`shared/loomwork/loader.ts`); the Nuxt pieces are `app/components/ShopView.vue` (rendered by `ContentView.vue` for `kind: 'shop'` views), the cart link in `app/components/SiteHeader.vue`, `server/api/commerce/*` and the helpers at the end of `server/utils/loomwork.ts`.

## Showcase sections: video, music, events and booking

Spec 059 adds twelve section types to the shared core (`shared/loomwork/showcase.ts`), each with a component in
`app/components/sections/`. Any site can use them by adding the component to a page type's `sections` picker; the
[Halcyon Hart](../../samples/halcyon-hart/) sample (an event DJ, deployed at dj.loomwork.link) uses all of them.

| Section type | Fields (CMS) | What it renders |
|--------------|--------------|-----------------|
| `video_hero` | `eyebrow`, `video_webm`, `video_mp4`, `video_webm_720`, `video_mp4_720`, `poster`, `poster_alt`, `caption` | A full-bleed background video (autoplay, muted, loop, `playsinline`, poster) behind the page headline and buttons; 1080p files on large screens, 720p otherwise. The server renders the poster only; the video is added in the browser unless the visitor prefers reduced motion or has Save-Data on. A button pauses it. Use it as a page's first section and it replaces the plain hero |
| `anchor_nav` | `heading`, `links[]` (`label`, `anchor`) | A sticky in-page navigation for one-page layouts (`anchor` is a section's anchor or a path) |
| `mix_list` | `heading`, `intro`, `anchor`, `mixes` (references), `cta_*` | A playlist with play buttons and waveforms that hands the list to the persistent player |
| `streaming_embeds` | `spotify_url`, `spotify_profile_url`, `mixcloud_url`, `mixcloud_profile_url`, `note` | Spotify and Mixcloud players behind consent (below) |
| `theme_nights` | `nights` (references; each night has a `mix`) | Cards with a "Play the sample mix" button |
| `pricing_packages` | `packages`, `add_ons` (references), `note`, `cta_*` | "From" prices, inclusions, add-ons (`per_event` or `per_hour`) |
| `event_calendar` | `events`, `availability` (references), `show_ics` | Upcoming events by month with schema.org `Event` JSON-LD and an "Add to calendar" `.ics` download (built in the page, no server route), then booked, on-hold and public-event dates |
| `case_studies` | `studies` (references: `video_mp4`, `image`, `event_type`, `venue_type`, …) | Poster cards that open the film in a `<dialog>` lightbox (and link to the file without JavaScript) |
| `testimonials` | `testimonials` (references) | Quote cards |
| `epk_download` | `pdf`, `zip`, `photos`, `rider`, `contact_email` | A press kit: download buttons, press photos, tech rider |
| `form_embed` | `form_key`, `note` | A CMS form on a content page (the page route loads it) |
| `social_links` | `links[]` (`platform`, `label`, `url`) | Profile links |

Sections with an `anchor` field get it as their `id`. Showcase sections receive all their resolved fields and follow
references two levels deep (a theme night's mix, with its audio).

**The persistent audio player.** `shared/loomwork/player.ts` is a small state machine (idle → loading → playing ⇄
paused → ended, or error) with a store. One player bar and one `<audio>` element live in `app/app.vue`, outside `<NuxtPage>`, so
playback carries on across client-side navigation; sections only dispatch actions (`load`, `toggle`, `next`, `prev`,
`seek`). It sets the Media Session metadata and handlers (lock screen and media keys), and every control is a
button or a range input. Mix items need an `audio` file (AAC `.m4a` plays everywhere), and may have `cover_image`,
`duration_seconds` and `waveform` (comma-separated peak levels).

**Spotify and Mixcloud: how to integrate.** Paste your own URLs into the section's fields:
- `spotify_url`: a share link to a playlist, album, artist, track, show or episode, such as
  `https://open.spotify.com/playlist/<id>` (Share → Copy link in Spotify), or a `spotify:playlist:<id>` URI. The
  starter turns it into `https://open.spotify.com/embed/...`.
- `mixcloud_url`: a show URL, `https://www.mixcloud.com/<user>/<show>/`. The starter builds the Mixcloud widget.
- `spotify_profile_url` and `mixcloud_profile_url`: links to your profiles, shown under the players.

Both players set cookies when they load, so they are behind consent: until the visitor chooses, each shows a
click-to-load placeholder naming the platform ("Load Spotify player"), with an "Always load music players"
checkbox. URLs in any other form are not embedded (the section falls back to the profile link). The Halcyon Hart
sample uses placeholder IDs that point to empty content (`playlist/0000000000000000000000` and a Mixcloud user
`halcyon-hart-example`), never a real artist.

**Consent categories.** `analytics.ts` has two categories, each with its own first-party cookie: `analytics`
(`lw_consent`: GA4, GTM) and `embeds` (`lw_consent_embeds`: Spotify, Mixcloud). When the content model has a
`streaming_embeds` section, `chrome.embeds` lists the providers, "Cookie settings" appears in the footer with a
choice per category, and the generated privacy page describes the players.

## Lightbox

Content images open in a lightbox: a modal `<dialog>` with the image fitted to the screen, its caption (the
figure's `figcaption`, else the alt text, plus a credit when there is one), "3 of 8" and Previous/Next within a
group, and zoom. The code is `shared/loomwork/lightbox.ts` (no dependencies, identical in every JavaScript
starter); the styles are the `.lw-lightbox` rules in `app/assets/site.css`.

- **Which images.** Images in rich text, image and gallery fields and sections, image-and-text sections, repeaters
  (steps), a collection item's main image (in its header), post images, contact maps, product galleries, image
  cards that don't link anywhere, and the showcase theme nights, packages, case studies without a film and press
  photos (these keep their full-size link and always open). The case-study films keep their own video `<dialog>`.
  Not: page hero images, icons, logos, avatars, decorative images (`alt=""`), parallax and other motion layers, images
  inside links, and images that aren't meaningfully larger (1.25×) than they are shown.
- **Galleries.** Every image of a gallery (a gallery section, or a field with several images) opens in the lightbox
  whatever its alt text, unless it is tiny, so visitors can step through the whole gallery; each gallery is its own
  group. Alt texts come from a parallel `<field>_alt` list (`images_alt`, `gallery_alt`), matched by position, and
  are never shown as fields. Each image's caption is its alt text, else "<title> — photo 2 of 5"
  (`galleryCaption`). Logo lists never enlarge.
- **Progressive enhancement.** The server wraps each eligible image in `<a href="<full image>" data-lightbox="auto">`
  (`lightboxAttrs`/`lightboxLink`, and `wrapHtmlImages` for rich text), so without JavaScript the link opens the
  image. `app/plugins/lightbox.client.ts` starts the viewer once (and re-scans on `page:finish`); it listens on the
  document, so it keeps working after client-side navigation.
- **In your components.** Give `LwImage` (`app/components/LwImage.vue`) the `lightbox` prop (`true`, or options such as
  `{ group, caption, credit, always, gallery }`) for an image that isn't inside a link, and pass CMS HTML through
  `wrapHtmlImages(html)` before rendering it raw.
- **Opt in or out.** Add `data-lightbox` to an image (in rich text or your own markup) to always allow it,
  `data-no-lightbox` to an image or any container to leave it out, or `data-lightbox-scope` to a container to
  enlarge every image with alt text inside it.
- **Groups.** Previous/Next browse the links inside the closest `data-lightbox-group` container (a gallery, a
  product, a story band), else the same `<article>`, else the page; links with the same
  `data-lightbox-group="name"` form a group wherever they are.
- **Keyboard and touch.** ←/→ browse (Home/End jump), Esc or the Close button closes, the backdrop closes, focus
  returns to the image you opened. Double-click, double-tap, Z or the Zoom button zoom to 2× (or the natural size if
  smaller) at the pointer; drag or use the arrow keys to pan while zoomed. Swipe left or right to browse; pinch-zoom
  is left to the browser. The page doesn't scroll while it is open, and `prefers-reduced-motion` turns off the
  fade and zoom animation.

## How it works

```
app/pages/[...slug].vue      one route for the whole site; renders the view model and sets <head>
app/components/              layout, hero, cards, generic field renderer, and sections/*
app/composables/useLoomworkHead.ts   seo block → useHead (title, meta, link, JSON-LD)
server/api/view.get.ts       path → view model (used during SSR and client navigation)
server/api/preview.get.ts    enter preview;  server/api/exit-preview.get.ts  leave it
server/api/revalidate.post.ts  webhook: verify signature, purge caches
server/api/forms/[key]/submit.post.ts  the form proxy (server-held key);  events.post.ts  funnel events
server/api/forms/[key]/files.post.ts   file fields: one file to the CMS, the upload object back (LOOMWORK_FORM_FILES)
server/middleware/redirects.ts  CMS redirects;  server/middleware/cache-headers.ts  CDN caching
app/plugins/site-config.ts   public site settings (demo, Turnstile, analytics) into the page payload
app/components/SiteAnalytics.vue, ConsentBanner.vue   analytics head scripts, consent, page views
app/components/LoomworkForm.vue, FormField.vue, BuiltinPage.vue   forms and the built-in pages
server/routes/*.ts           robots.txt, sitemap.xml, sitemaps/[name], llms.txt, llms-full.txt, rss.xml
shared/loomwork/             framework-neutral core (routing, schema-driven rendering, SEO, security, cache)
```

`shared/loomwork/` is the same in every JavaScript starter. `loader.ts` is server-only: it holds the
API keys.

### Routing

On each request the loader (cached) reads the site settings, the page types and collections with
their schemas, and the pages and collection items, then builds a route table from the url patterns:

| Pattern | Route |
|---------|-------|
| `/` (home page type) | `/` |
| `/{slug}` | landing and contact pages: `/about`, `/faq`, `/contact` |
| `/brew-guides/{slug}` | page type detail; `/brew-guides` lists them (below a page with that path, or as a generated index) |
| `/cafes/{fields.slug}` | collection item detail; `/cafes` lists the items |
| `/faq#{fields.slug}` | anchored items, shown inline on `/faq` (unless the page already references them) |
| site `posts.url_pattern`, e.g. `/journal/{slug}` | posts; `/journal` is the blog index, with `?page=2`, `/journal/category/<slug>`, `/journal/tag/<slug>` and `/journal/author/<slug>` |
| `/collections/<key>` | a fallback list for any collection, with or without a url pattern |
| `/<locale>/…` | the same routes in another locale from the site's `locales` |

Navigation is built from content: home, the landing pages (pages that list other content first),
the blog, the FAQ page and the contact page.

### Caching

- API responses are cached in memory for 60 seconds and served stale while they refresh
  (`shared/loomwork/cache.ts`). The webhook purges the cache.
- Rendered pages send `Cache-Control: public, max-age=0, s-maxage=60, stale-while-revalidate=600`,
  so a CDN in front of the server can cache them briefly. Preview responses send `private, no-store`.
- `routeRules` cache the text outputs (`swr: 300`).
- On Vercel or Netlify you can add ISR with `routeRules: { '/**': { isr: 60 } }`. ISR caches by
  URL, not by cookie, so preview pages would be cached too: either configure your host's ISR bypass
  for preview requests, or serve preview from a separate deployment without ISR.

### Preview

1. Set `LOOMWORK_PREVIEW_TOKEN` (a write key) and `LOOMWORK_PREVIEW_SECRET`.
2. Open `/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/journal/my-draft` (set this as the
   preview URL in the Admin UI). It checks the secret, sets an httpOnly cookie signed with the secret
   (valid for an hour) and redirects to `path`.
3. While the cookie is valid, the server fetches with the write key and `preview=1`, skips every
   cache and shows a banner. Responses are `private, no-store` and `X-Robots-Tag: noindex`.
4. `/api/exit-preview?path=/…` clears the cookie.

The write key is only ever read in server code; the smoke test checks it appears nowhere in HTML,
JavaScript or the build output.

### Revalidation

Create a webhook in the Admin UI (Settings → Webhooks) or with the API:

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/webhooks" -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Nuxt site","url":"https://www.example.com/api/revalidate","events":["page.all","post.all","collection_item.all"],"secret":"<LOOMWORK_WEBHOOK_SECRET>"}'
```

`/api/revalidate` verifies `X-CMS-Signature` (HMAC-SHA256 of `{timestamp}.{raw body}`) and rejects
timestamps older than five minutes. Then it drops the content cache and Nitro's route cache and
answers `{ revalidated: true, paths: [...] }` with the affected paths. With a CDN in front, purge
those paths (or everything) from the same handler.

The in-memory cache is per server instance. With several instances, each one refreshes within the
cache lifetime (60 s); for instant updates everywhere, send the webhook to each instance or use a
shared Nitro storage driver.

## Members-only content

Loomwork can restrict pages, posts and collection items to visitors who hold an access tag
([guide](https://www.loomwork.link/docs/members-only-content/)). This starter renders public content and does not
sign visitors in. To add a members' area:

1. Sign visitors in your own way, and keep each visitor's id and access tags in a server-side session or a signed,
   HTTP-only cookie.
2. Put the environment's visitor signing secret (Admin UI → Settings → Visitor access) and its environment id in
   server-only settings (`runtimeConfig`, not `runtimeConfig.public`).
3. In a server route (or a page whose `routeRules` switch off prerendering and caching), sign a token per request and read with it:

   ```ts
   import { signVisitorClaims } from '@loomwork-cms/client';
   const claims = await signVisitorClaims({ secret, audience, subject: user.id, tags: user.tags });
   const page = await cms.withVisitor(claims).pages.getOrNull('guide', slug);
   setHeader(event, 'Cache-Control', 'private, no-store');
   ```
4. Never prerender or cache what was read with a visitor's token, and send `Cache-Control: private, no-store` on
   those pages. Public pages can stay cached: they never hold restricted content.

Images and files stay public. Restricting a page does not restrict its media.

## Tests

```bash
pnpm test         # unit tests: routing, security, SEO, cache, demo notices, analytics, forms, the submit route, and the loader + components against six of the sample sets
pnpm test:smoke   # smoke test against the running demo API (builds must exist: pnpm build)
pnpm screenshots  # light/dark, desktop/mobile screenshots of home, a post and the FAQ page (server must be running)
```

The unit tests serve each sample package (`samples/dist/*.loomwork.json`, built automatically if
missing) through a fake API, render every page with every section, every collection with a route,
the blog and localized routes, and render the components to HTML.

The smoke test starts the built server on port 4200 (or uses `BASE_URL`), and checks home, a landing
page, the blog, a post, FAQ, contact, a collection item, the localized home, robots.txt, sitemap.xml,
llms.txt and rss.xml: status 200, `<title>`, canonical, `og:image`, JSON-LD that parses and has
`@type`, and no write key anywhere.

## Deploy

The default Nitro preset is `node-server`: `pnpm build` produces `.output/`, which runs with
`node .output/server/index.mjs` anywhere Node 22+ runs. Set `NITRO_PRESET` at build time for other
hosts.

| Host | How |
|------|-----|
| Docker | `docker build -f starters/nuxt/Dockerfile -t my-site .` from the repo root, then `docker run -p 4200:3000 --env-file starters/nuxt/.env my-site` |
| Vercel | Import the repo, root directory `starters/nuxt`, framework Nuxt (preset detected). Add the environment variables |
| Netlify | Base directory `starters/nuxt`, build `pnpm build`, preset detected (`netlify`) |
| Cloudflare Workers / Pages | `NITRO_PRESET=cloudflare_module pnpm build`; set the variables as `NUXT_LOOMWORK_*` secrets (Workers have no `process.env` by default) |
| Azure App Service / Container Apps | Use the Docker image, or `NITRO_PRESET=azure` for Static Web Apps with functions |

Outside this repository, replace `"@loomwork-cms/client": "workspace:*"` and `"@loomwork-cms/forms": "workspace:*"` with the
published packages and drop the `build:client` scripts.

MIT licensed, like the other starters and the client libraries: use it for open or closed-source sites.
The Loomwork server it talks to is AGPL-3.0; see [LICENSING.md](../../LICENSING.md).

## Deploy on Railway

[`railway.json`](railway.json) is the service's config as code: it builds this starter's `Dockerfile`, checks
`/robots.txt` before switching traffic and restarts on failure. In this repository set the service's config file
path to `/starters/nuxt/railway.json` and leave the root directory empty (the Dockerfile builds from the
repository root); in a project made with `create-loomwork-site`, `railway.json` sits at the root and builds the
project's own `Dockerfile`. Then set these variables and generate a domain:

| Variable | Value |
|----------|-------|
| `LOOMWORK_API_URL` | your Loomwork API, e.g. `https://cms.example.com` |
| `LOOMWORK_READ_TOKEN` | an environment read key (`cms_read_…`) |
| `LOOMWORK_PREVIEW_TOKEN` | a write key, server-side only, for draft preview (optional) |
| `LOOMWORK_PREVIEW_SECRET` | a long random value (`openssl rand -hex 32`) |
| `LOOMWORK_WEBHOOK_SECRET` | another long random value; use the same one on the Loomwork webhook |
| `SITE_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` (or your custom domain) |

The API must be reachable from Railway (the health check renders a route that reads from it). Template steps and
variables for all five starters: [deploy/railway/starters.md](https://github.com/sirforce/loomwork/blob/main/deploy/railway/starters.md).

## AI-assisted development

[AGENTS.md](AGENTS.md) tells coding agents how this starter works: where content is fetched, how a URL
becomes a page, how to add a page type and its component, preview, revalidation, env vars and the tests to
run. [CLAUDE.md](CLAUDE.md) points to it, so tools that read either file find it.

Connect the Loomwork MCP server (`@loomwork-cms/mcp`, MIT) so the agent can work with your content too:

The examples use `http://localhost:3800`, the API of the product stack (`docker compose up` at the repository root:
API 3800, Admin UI 3801, media 10000). With the demo stack from the quick start (`pnpm demo <set>`: API 3960,
Admin UI 3961, media 10160), use `http://localhost:3960` and the keys in `.env.demo`.

```bash
# Claude Code
claude mcp add loomwork -e LOOMWORK_API_URL=http://localhost:3800 -e LOOMWORK_READ_TOKEN=cms_read_... -- npx -y @loomwork-cms/mcp
# Hosted (the API runs with MCP_ENABLED=true)
claude mcp add --transport http loomwork https://cms.example.com/mcp --header "Authorization: Bearer cms_read_..."
```

Cursor (`.cursor/mcp.json`):

```json
{ "mcpServers": { "loomwork": { "command": "npx", "args": ["-y", "@loomwork-cms/mcp"], "env": { "LOOMWORK_API_URL": "http://localhost:3800", "LOOMWORK_READ_TOKEN": "cms_read_..." } } } }
```

With a read key the agent can read the content model, content, SEO and forms. Add `LOOMWORK_WRITE_TOKEN`
(`cms_write_…`, a development-environment key) to let it create page types and collections, draft content,
upload media and read form submissions. Publishing always needs your explicit confirmation. The
`implement_page_type` prompt builds a component for a page type following this starter's conventions.

For the docs, point the agent at the API's `llms.txt` and `llms-full.txt`. Guide:
https://loomwork.link/docs/build-with-ai/
