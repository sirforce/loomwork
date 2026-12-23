# Loomwork starter: Astro

A complete website for any Loomwork environment, built with Astro 7 and the Node adapter
(standalone). By default every content page is prerendered: `astro build` fetches everything from
the delivery API and writes HTML, optimised images and feeds to `dist/client/`. Rebuild it when
content changes. A few routes run on demand in the Node server (`dist/server/entry.mjs`): the form
proxy, the run-time site config, `/privacy`, `/forms/<key>` and the shop (see Commerce). Set `LOOMWORK_ADAPTER=node` to
render every page on request instead, with draft preview and a signed revalidation webhook.

It renders whatever content model you give it: home, landing and contact pages with all the
core section components, an FAQ page, a blog with categories, tags, authors and pagination, any
other page type and collection, and localized routes. Every `<head>` tag comes from the API's
resolved `seo` block.

![Home page](screenshots/home-desktop-light.jpg)

## Quick start

Needs Node 22 or later, pnpm and, for the demo stack, Docker.

```bash
# 1. At the repository root: install, then start the demo stack with a sample set (needs Docker)
pnpm install
pnpm demo ember-and-oak   # API http://localhost:3960, Admin UI http://localhost:3961; writes the keys to .env.demo

# 2. Give the starter its settings: it reads starters/astro/.env.local, not .env.demo
cp starters/astro/.env.example starters/astro/.env.local
#    Open .env.demo and paste its LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN into starters/astro/.env.local.
#    LOOMWORK_API_URL is already http://localhost:3960 there.

# 3. Run it
pnpm --filter @loomwork-cms/starter-astro dev   # http://localhost:4101
pnpm --filter @loomwork-cms/starter-astro build   # prerendered pages in dist/client, server in dist/server
pnpm --filter @loomwork-cms/starter-astro start   # serve both on port 4101
```

Server mode:

```bash
LOOMWORK_ADAPTER=node pnpm --filter @loomwork-cms/starter-astro build
pnpm --filter @loomwork-cms/starter-astro start   # node dist/server/entry.mjs on port 4101
```

## Environment variables

Secrets are declared with `astro:env` (`context: 'server', access: 'secret'`), so they're never
bundled into client code and, in server mode, are read at runtime.

| Variable | Required | What it's for |
|----------|----------|---------------|
| `LOOMWORK_API_URL` | yes | The API's base URL, e.g. `https://cms.example.com` |
| `LOOMWORK_READ_TOKEN` | yes | An environment **read** key |
| `SITE_URL` | yes | This site's public URL |
| `LOOMWORK_MEDIA_ORIGINS` | | Media origins whose images Astro may optimise (default: the API's origin) |
| `LOOMWORK_IMAGES_UNOPTIMIZED` | | `true` to serve media straight from storage, without Astro's image optimisation: for setups where the server can't reach the media host (such as the local showcase, where media is on the host's `localhost`). Read at build time |
| `LOOMWORK_ADAPTER` | | `node` to render every page on request (default: prerendered pages plus on-demand routes) |
| `LOOMWORK_PREVIEW_TOKEN` | server mode | An environment **write** key, used only on the server for drafts |
| `LOOMWORK_PREVIEW_SECRET` | server mode | The secret your preview links carry |
| `LOOMWORK_WEBHOOK_SECRET` | server mode | The secret set on the Loomwork webhook |
| `LOOMWORK_BUILD_HOOK_URL` | | Server mode: a static host's build hook to call after a verified webhook |
| `LOOMWORK_CACHE_TTL` | | Server mode: seconds API responses stay in the in-memory cache (default 300) |
| `LOOMWORK_PAGE_TYPES`, `LOOMWORK_COLLECTIONS` | | Extra page types or collections, if discovery misses one |
| `LOOMWORK_API_INTERNAL_URL` |  | The API's private address for server-to-server calls at run time (builds still use `LOOMWORK_API_URL`). Lets the API tell your site's server from other callers |
| `LOOMWORK_ADMIN_ORIGIN` |  | The Admin UI's origin, allowed to show this site in its preview frame (CSP `frame-ancestors`), e.g. `https://cms.example.com` |
| `LOOMWORK_TRUSTED_PROXY_HOPS` |  | How many reverse proxies add to `X-Forwarded-For` in front of this site (default 1). Used to find the visitor's IP for the per-visitor limits on forms and commerce |
| `LOOMWORK_TRUST_CF_CONNECTING_IP` |  | `true` only behind Cloudflare: take the visitor's IP from `CF-Connecting-IP` (default off) |
| `KEEP_ALIVE_TIMEOUT` |  | Milliseconds the server keeps an idle connection open (default 65000 in the Docker image, longer than the proxy in front; read by `scripts/keep-alive.cjs`, which the Docker image preloads) |

### Launch variables

All optional; unset means the feature is off. Analytics ids and the Turnstile site key are public
values: the browser reads them at run time from `/api/site-config`, so one build or image works in
every environment.

| Variable | What it's for |
|----------|---------------|
| `LOOMWORK_DEMO_LINKS` | Demo sites: the footer's "More demos" list, `Label\|https://url` pairs separated by commas. Unset: the seven showcase demos on `*.loomwork.link`, without the one at `SITE_URL` |
| `LOOMWORK_DEMO` | `true` for a demo site: the demo bar and "SAMPLE SITE" pill, "Fictitious, for demonstration only" notices, buy/book/sign-up buttons sent to `/demo`, titles ending "(Loomwork demo)" and a JSON-LD organization description that says the business is fictitious |
| `LOOMWORK_FORM_FILES` | What a form's file fields do. `upload` (the default): a file input; the chosen file is uploaded through this site's own route (`POST /api/forms/<key>/files`, same-origin, 10 MB) to the forms API, and the upload is the field's answer. `demo`: a file input for demonstration, nothing is uploaded. `off`: a note in place of the field, and no upload route. A demo site (`LOOMWORK_DEMO=true`) is `off` unless this says `upload` |
| `LOOMWORK_DEMO_FILES` | `true` means `LOOMWORK_FORM_FILES=demo`, whatever that variable says (it came first, and keeps its meaning): a real file picker, for demonstration. The chosen file never leaves the browser and nothing is sent for the field; a required file field still stops the form. Not tied to `LOOMWORK_DEMO` |
| `TURNSTILE_SITE_KEY` | Cloudflare Turnstile site key: the widget appears on the last step of every form (the secret stays on the API as `TURNSTILE_SECRET_KEY`) |
| `LOOMWORK_SITE_ID` | The `site` property sent with every analytics event, e.g. `coffee`; demos also leave the demo with this subdomain out of "More demos" |
| `POSTHOG_KEY`, `POSTHOG_HOST` | PostHog, cookieless (host defaults to `https://us.i.posthog.com`) |
| `PLAUSIBLE_DOMAIN`, `PLAUSIBLE_SRC` | Plausible, cookieless (`PLAUSIBLE_SRC` for a self-hosted script) |
| `GA4_MEASUREMENT_ID` | Google Analytics 4 (sets cookies: loads only after consent) |
| `GTM_CONTAINER_ID` | Google Tag Manager (sets cookies: loads only after consent) |


## Forms

`/contact` renders the CMS form with the key `contact` (spec 053) under the site's contact page,
if the CMS has one. Any other published form is at `/forms/<key>`. Forms are drawn by one
framework-neutral renderer in `src/lib/loomwork/`:

- `form-html.ts` writes accessible native controls for every field type of the form engine
  (`@loomwork-cms/forms`): text, email, phone, URL, number, date, time, single and multiple choice,
  dropdown, yes/no, rating, NPS, scale, consent, name, address, read-only calculations, hidden
  fields filled from the query string, statements, headings and sections. Errors are linked with
  `aria-describedby`.
- File fields upload (`LOOMWORK_FORM_FILES`, default `upload`). The browser never talks to the CMS:
  choosing a file posts it to this site's `/api/forms/<key>/files?field=<field key>`
  (`form-upload.ts`), which passes the one file on to the forms API with the server-held read key
  and the visitor's address, and answers the upload (`{ id, name, size, type, url }`); that object
  is the field's answer. The field shows the file's name and size, progress while it travels and
  Remove; Send waits for an upload in flight; a file over 10 MB or outside the field's `accept` is
  refused before it is sent, and the API's own refusals are shown at the field. The route is
  same-origin only, refuses a body over 10 MB + 64 KB on its declared length and stops reading one
  that turns out longer, and takes exactly one part named `file`; put a proxy's own body limit and
  timeouts in front of it. Without JavaScript the form posts multipart: the file is uploaded first
  and carried across steps in a signed field (`_lw_files`), and a step shown again says which file
  is attached. The upload's address is never shown or linked. With `demo` the field is a picker
  whose file never leaves the browser; with `off` it is a note; in both a required file field stops
  the form, and the upload route answers 404.
- `form-dom.ts` runs it in the browser: one step at a time with progress, Back and Next (Enter
  continues), jump rules, conditional fields, calculations and per-step validation with focus on
  the first error. Turnstile loads on the last step only, and only when `TURNSTILE_SITE_KEY` is set.
  It sends `view` and `start` events, and fetches a fresh definition and started token on load.
- `forms.ts` holds the state machine and the server side. The browser posts to the site's own
  `/api/forms/<key>`, which calls `client.forms.submit()` with the server-held read key, so no
  key reaches the browser. Field errors (422) go back to their fields; 403 (spam check), 409
  (closed) and 429 (rate limit) become plain messages. The honeypot (`website`) is passed through.
  The visitor's address goes to the API as `X-Forwarded-For` (used when the API has `TRUST_PROXY`
  set to trust the site).
- After a submit the form is replaced by the ending from the API's response: its title, then its
  rich text when it has some (otherwise its plain message), then its button; an ending with a
  redirect URL sends the respondent there instead. The form route cleans the rich text once more
  (`sanitizeEndingHtml` in `html.ts`: text formatting, links, lists, `h3`/`h4` and quotes only) and
  the button must lead to an http(s) address or a path of the site. Where the rich text is put on
  the page (`endingInnerHtml` in `form-html.ts`, on the server and in the browser) it goes through
  `sanitizeEndingBody` of `@loomwork-cms/forms` again, the allowlist the API uses. Without JavaScript the same
  ending shows after the post, carried in the signed result cookie (`form-native.ts`).
- An ending can belong on a page of the site (`ending.page` in the API's response). The form then
  keeps the rendered ending (title, rich text, button; no answers) in `sessionStorage` and goes to
  that page, where it is shown once as a status panel at the top of the content and removed from
  storage as it is read (`form-result.ts`, `form-result-dom.ts`; `src/components/FormResult.astro` in `Base.astro` starts
  it on every page and fetches the reader only when a result is waiting). The server never renders
  a result, so pages stay cacheable; a reload shows the page without it. Without JavaScript, or
  without session storage, the ending is shown in place with a "Continue to …" link to the page.
- If the CMS has no published `contact` form (or predates the form builder), a built-in form
  (name, email, message) is used and sent with the plain contact body.

On demo sites the contact page says messages go to the Loomwork team, not the fictional business.

## Analytics

`src/lib/loomwork/analytics.ts` (config, consent, events) and `analytics-client.ts` (browser) make
a small pluggable layer. Each provider loads only when its variable is set:

```bash
# PostHog (posthog-js): cookieless mode, so no cookies or storage; no person profiles
POSTHOG_KEY=phc_xxx LOOMWORK_SITE_ID=coffee
# Plausible: no cookies
PLAUSIBLE_DOMAIN=coffee.example.com
# Google Analytics 4 and/or Google Tag Manager: cookie banner + Consent Mode v2
GA4_MEASUREMENT_ID=G-XXXXXXXXXX
GTM_CONTAINER_ID=GTM-XXXXXXX
```

- Page views are recorded on load and on client-side navigations (history API).
- `track(event, props)` from `analytics-client.ts` sends an event to every enabled provider; the
  forms use it for `form_viewed`, `form_started` and `form_submitted`.
- **Consent:** when GA4 or GTM is on, a cookie banner asks first (Accept / Reject, remembered in
  the first-party `loomwork_consent` cookie; "Cookie settings" in the footer reopens it). Google
  Consent Mode v2 defaults every storage type to `denied`, and the Google scripts are not added to
  the page until the visitor accepts. PostHog and Plausible are cookieless and need no consent.
- GTM's `<noscript>` iframe is left out on purpose: visitors without JavaScript can't give
  consent. Add it to the layout yourself if your site doesn't need consent.
- `/privacy` lists only the providers that are on.
- **Another provider:** add its variable to `analyticsConfig()`, an entry to `PROVIDERS` (name,
  whether it sets cookies, its privacy text), and a block to `setUp()` in `analytics-client.ts`
  that loads it and registers a `tracker.add()` sink. Nothing else changes. Raw HTML from the
  environment is deliberately not supported.
- PostHog uses the `posthog-js` package, imported only when `POSTHOG_KEY` is set, in its cookieless
  mode: `cookieless_mode: 'always'` (plus `persistence: 'memory'` as a second guard),
  `person_profiles: 'identified_only'`, `capture_pageview: 'history_change'`, no session recording or
  autocapture, and the `site` super property (`posthogOptions()` in `analytics.ts`). Nothing is stored in
  the browser; PostHog counts unique visitors and sessions on its servers from a hash of the IP address and
  user agent with a salt that changes every day. The PostHog project must have Settings → Web analytics → Cookieless tracking turned on, or PostHog drops the events.

## Commerce

When the CMS has a commerce catalog (spec 057), the site becomes a shop. Nothing to configure here: no new
environment variables, the read key you already have is enough.

**In Loomwork:** install the "Commerce catalog" template (Admin UI, or a sample set that includes it), add products
and variants (prices in minor units, one currency per cart), and under **Admin UI → Settings → Commerce** enable
Stripe, PayPal, Shopify and/or Amazon Pay and choose test or live mode with their credentials. The site detects the
catalog from `GET /v2/commerce/products/` and then shows "Shop" in the navigation and a cart link with a count in the
header. Without a catalog, `/shop` URLs keep rendering whatever content the CMS has there, exactly as any other
content page.

| Route | What |
|---|---|
| `/shop` | Listing with a category filter (`?category=`, categories from the `product_categories` collection when the CMS has one) and pagination (`?page=`) |
| `/shop/<slug>` | Product: gallery, variant picker (options → variant, price, compare-at price, availability), quantity, add to cart, related products, `Product` + `Offer` JSON-LD per variant |
| `/shop/cart` | The cart (noindex): quantities, removal, problems (unknown, archived, out of stock, quantity, mixed currency), subtotal, one checkout button per enabled provider |
| `/shop/thanks` | Order status (noindex): polls until paid or failed, then empties the cart |
| `/api/commerce/quote`, `checkout`, `paypal-capture`, `order-status` | The site's own routes; they call `/v2/commerce/…` with the server-held key |

The shop pages and `/api/commerce/*` render on request (`prerender = false`), so they need the Node adapter's server
(`pnpm start`, the Dockerfile) even when the rest of the site is prerendered; a purely static host serves the content
pages only. Product reads are cached in memory for `LOOMWORK_CACHE_TTL` seconds like other content.

- **Cart:** kept in the browser's `localStorage` (`loomwork_cart`; strictly functional and listed on the privacy
  page). Every change is re-priced by the CMS (`POST /v2/commerce/quote/`); prices from the browser are never
  trusted.
- **Checkout:** happens on the provider's hosted page, so card data never touches the site. Stripe and Shopify
  redirect; PayPal's JS SDK and Amazon Pay's `checkout.js` are loaded from the providers only after the visitor
  picks them (PayPal captures through `/api/commerce/paypal-capture`). Success returns to `/shop/thanks`, cancel to
  `/shop/cart`, both on `SITE_URL`.
- **Test mode and demos:** when the CMS reports `test_mode`, the cart shows the providers' test instructions (Stripe
  card 4242 4242 4242 4242 with any future date and any CVC; PayPal and Amazon Pay sandbox buyers; Shopify
  development store test payments). With `LOOMWORK_DEMO=true` a demo store notice is shown, buy buttons lead to the
  shop instead of `/demo`, and checkout buttons only render (and `/api/commerce/checkout` only works, else
  `403 LIVE_MODE_IN_DEMO`) while the CMS is in test mode, so a demo can never take a real payment.
- **Keys:** the read key stays on the server. The browser only talks to this site's `/api/commerce/*` routes, which
  forward the visitor's address and browser so the API's rate limits see the visitor.
- **Analytics:** `view_item`, `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout` and `purchase` go to
  every enabled provider (GA4 ecommerce, Google Tag Manager `ecommerce`, PostHog ecommerce names, Plausible revenue).
- **Content Security Policy:** this starter sends none by default. If you add one, `commerceCspSources()` in
  `src/lib/loomwork/commerce.ts` lists what PayPal and Amazon Pay need (Stripe and Shopify redirect).

The logic lives in the shared core (`src/lib/loomwork/commerce.ts`, `commerce-html.ts`, `commerce-dom.ts`); the Astro
pieces are `src/pages/shop/[...rest].astro`, `src/lib/shop-route.ts`, `src/components/Shop.astro` (the `<lw-shop>`
element that mounts the browser controller), the cart link in `src/components/SiteHeader.astro` and
`src/pages/api/commerce/*`.

## Motion sections (spec 059)

Eight section types for scroll-driven, product-launch pages. They live in the shared core
(`src/lib/loomwork/motion.ts` for the view models and the maths, `motion-html.ts` for the markup,
`motion-dom.ts` for the browser behaviour), so the Next.js and Astro starters render them identically. Add them to
a page type's `sections` component picker in the CMS; the `volta` sample set (`samples/volta`) uses all of them.

| Component key | What it does | Without motion (reduced motion, no JavaScript) |
|---|---|---|
| `parallax_hero` | Layered scene (`layers`: image, `role` background/midground/foreground/subject, `depth` 0–1, `colour_swap`) moving at different speeds; the copy rises in on load. First on a page, it replaces the page hero and holds the `h1`. | A still, layered hero |
| `pinned_sequence` | `steps` (title, text, image): the image column sticks while the steps scroll past, cross-fading. | Steps with their images inline |
| `exploded_view` | Transparent part `layers` on one canvas, each with `offset_x`/`offset_y` (% of the canvas) and a label at `anchor_x`/`anchor_y`; they separate as you scroll. Parts and notes are a `<dl>` for screen readers. | The exploded diagram, static |
| `image_sequence` | `frames` (media, in order) drawn to a canvas as you scroll: frames preload coarse to fine once the section is near; a "Turn" slider gives keyboard control. `scroll_length` short/medium/long. | The first frame, plus the slider |
| `counters` | `items` (value, decimals, prefix, unit, label, note) count up when they come into view. | The final numbers (always in the HTML) |
| `story_band` | `moments` (references to a collection with title, year, text, image) scroll sideways as you scroll down. | A horizontally scrollable, keyboard-focusable row |
| `colour_switcher` | `product` (a commerce product) and `colourways` (items with `name`, `swatch`, `option_value`, `image`, `hero_image`): radio swatches swap the render, link to `/shop/<product>?sku=<first variant in that colour>` and swap the parallax hero's subject. | Works without JavaScript too (CSS `:has()`) |
| `feature_spotlight` | `features` references as cards with a cursor-following highlight (fine pointers only). | Plain cards |

How the motion is done, and the rules it follows:

- **CSS first.** The parallax and the exploded view use CSS scroll-driven animations (`animation-timeline:
  scroll()` and a named `view-timeline`) that drive a registered custom property `--p`. Where they aren't supported,
  `motion-dom.ts` sets the same properties from one passive scroll listener and one `requestAnimationFrame` per
  frame, only for sections on screen (IntersectionObserver). Nothing listens to scroll when nothing moves.
- **Reduced motion.** Every rule that moves, pins or scrubs is inside `@media (prefers-reduced-motion:
  no-preference)` (a unit test checks the stylesheet), and the controller skips pinning, scrubbing, counting and
  parallax. Pinned stages use `position: sticky`: the page never takes over scrolling.
- **Accessible and readable without JavaScript.** Text and images are in reading order in the server HTML;
  decorative layers have empty `alt` and `aria-hidden`; stages that duplicate content are `aria-hidden`; images
  carry `width`/`height` and stages have an `aspect-ratio`, so nothing shifts as it loads.
- **Page transitions.** `@view-transition { navigation: auto; }` cross-fades between pages in browsers with
  cross-document view transitions (the header and the product render keep their place). The Next.js starter
  navigates client-side, so its soft navigations don't animate; full page loads do.
- **Pinned stages stick below the header:** change `--lw-sticky-top` in `globals.css` if you change the header.

The motion sections are dark by design (`--lw-ink`, `--lw-paper`, `--lw-glow` in `globals.css`). Try them locally
with the Volta sample: `scripts/demo-stack.sh volta`, then point this starter at the API it prints, with
`LOOMWORK_DEMO=true` for the demo bar.

## Lightbox

Content images open in a lightbox: a modal `<dialog>` with the image fitted to the screen, its caption (the
figure's `figcaption`, else the alt text, plus a credit when there is one), "3 of 8" and Previous/Next within a
group, and zoom. The code is `src/lib/loomwork/lightbox.ts` (no dependencies, identical in every JavaScript starter); the
styles are the `.lw-lightbox` rules in ``src/styles/globals.css``.

- **Which images.** Images in rich text, image and gallery fields and sections, image-and-text sections, repeaters
  (steps), detail and post images, contact maps, product galleries and image cards that don't link anywhere.
  Not: hero images, icons, logos, avatars, decorative images (`alt=""`), parallax and other motion layers, images
  inside links, and images that aren't meaningfully larger (1.25×) than they are shown.
- **Progressive enhancement.** The server wraps each eligible image in `<a href="<full image>" data-lightbox="auto">`
  (`lightboxAttrs`/`lightboxLink`, and `wrapHtmlImages` for rich text), so without JavaScript the link opens the
  image. `src/components/Lightbox.astro` (a script in the base layout; it re-scans on `astro:page-load`) starts the viewer once; it listens on the document, so it keeps working after client-side
  navigation.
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

## Demo sites, footer and privacy

- Every site's footer links to Loomwork (https://www.loomwork.link), the AGPL-3.0 source
  (https://github.com/sirforce/loomwork), https://brentferree.com/loomwork, Contact and Privacy.
- With `LOOMWORK_DEMO=true`, `src/lib/loomwork/demo.ts` adds the demo bar to the top of every page (about 36 px,
  signal yellow `#FFD60A` with `#111` text and a striped edge, in Loomwork's demo colours rather than the site's:
  "DEMO · <site> is a fictional business. Nothing here is real or for sale. · Built with Loomwork →", `role="note"`,
  not dismissible), a fixed "SAMPLE SITE" pill in the bottom-left corner (after the main content in tab order,
  hidden in print), and footer links to www.loomwork.link, the demo gallery, the source, the project page and the
  other demos (`LOOMWORK_DEMO_LINKS`). It also marks the page models: sections, listings and detail pages with products, prices, menus,
  bookings, plans, sign-ups, jobs or events get the inline "Fictitious, for demonstration only"
  note. Buttons that would buy, book or sign up lead to `/demo` unless they point at a real page of
  the site.
- `/privacy` (`privacy.ts`) says what is collected (analytics as configured, form submissions stored
  in the CMS and emailed to the Loomwork team, Turnstile), what isn't (no ad trackers, nothing sold),
  retention (submissions up to 12 months) and the contact address info@loomwork.link.

## How it works

### Content-model agnostic

`src/lib/loomwork/` is framework-neutral and identical to the Next.js starter's:

- **Discovery** (`site-index.ts`): page types (`home`, `landing-page`, `contact-page` and every type
  in use), collections (from the sitemap index, the site's llms.txt settings and `faqs`), URLs from
  each item's resolved `seo.url`.
- **Routing** (`routing.ts`): request path → page, post, blog listing, collection item, collection
  index or FAQ; `allRoutes()` lists every path for `getStaticPaths`.
- **View models** (`content.ts`, `page-model.ts`): field types inferred from values (images, rich
  text, dates, numbers, booleans, links, lists, references, repeaters, components, nested sections).

The Astro components in `src/components/` only render those models. The 8 core section components
have their own layouts in `Section.astro`; any other component is rendered from its fields, so add
a branch there to give it a custom layout.

### Routes

| Path | What |
|------|------|
| `/` and `/<slug>` | Home, landing and contact pages, and other page types at their `url_pattern` |
| `/<posts base>` (`/journal`, `/blog`…), `/page/2`… | Blog index |
| `/<posts base>/<slug>` | Post: body, featured image, author card, categories, tags, related posts |
| `/<posts base>/category/<slug>`, `/tag/<slug>`, `/author/<slug>` | Filtered listings |
| `/faq` | The FAQ landing page, or a page built from the `faqs` collection |
| Collection paths, e.g. `/shop/<slug>` | Collection items and indexes (`/collections/<key>` for collections without pages) |
| `/fr/…` | Translated pages and posts for each non-default locale |
| `/robots.txt`, `/sitemap.xml`, `/sitemaps/<name>.xml`, `/llms.txt`, `/llms-full.txt` | From the API |
| `/rss.xml` | Built from the latest posts |
| `/api/preview`, `/api/exit-preview`, `/api/revalidate` | Server mode only |
| `/contact` | The CMS contact form (prerendered; the form refreshes on load) |
| `/forms/<key>`, `/privacy` | Any other published form, and the privacy page (on demand) |
| `/demo` | Where demo buy/book/sign-up buttons lead |
| `/shop`, `/shop/<slug>`, `/shop/cart`, `/shop/thanks`, `/api/commerce/*` | On demand: the shop when the CMS has a catalog, else the CMS content at those URLs (see Commerce) |
| `/api/forms/<key>`, `/api/forms/<key>/events`, `/api/site-config` | On demand: form proxy (definition, submit, view/start events) and the public run-time config |
| `/favicon.ico` | On demand: redirects to the icon the pages name (the site's logo, else `public/favicon.svg`) |

`/privacy`, `/demo`, `/forms/<key>` and the shop exist in the default locale only. Links to them from a page in
another locale have no locale prefix, and those pages show no language switcher (`defaultLocaleOnly` in
`src/lib/loomwork/paths.ts`).

### SEO

`src/layouts/Base.astro` renders the head with `renderHead(seo)`: the API's `meta_tags` and
`link_tags` (title, description, robots, canonical, hreflang, Open Graph with article dates, X card)
and one `<script type="application/ld+json">` per JSON-LD node, escaped so content can't break out.
Listings the site builds itself get the same kind of block from the site settings
(`GET /v2/seo/site/`). Canonical URLs use the environment's `base_url`: set it to your domain.

### Images

When the media library knows an image's size, `astro:assets` makes resized WebP variants with a
`srcset` (at build time when static, on request via `/_image` with the Node adapter). Width,
height and alt are always set; everything below the fold is lazy-loaded.

### Redirects

Prerendered builds write the redirects managed in Loomwork to `dist/client/_redirects` (Netlify and
Cloudflare Pages format; `*` becomes `:splat`). In server mode `src/middleware.ts` applies them per
request, including `410 Gone`.

### Rebuild on webhook (static)

Content changes need a rebuild. Either:

1. **Point a Loomwork webhook straight at your host's build hook.** In Loomwork, open
   **Settings → Webhooks**, add the build hook URL (Netlify: *Site settings → Build hooks*;
   Cloudflare Pages: *Settings → Builds → Deploy hooks*; Vercel: *Settings → Git → Deploy Hooks*;
   Azure Static Web Apps: trigger a GitHub Actions `repository_dispatch`) and subscribe to
   `page.published`, `page.unpublished`, `page.deleted`, `post.published`, `post.deleted`,
   `collection_item.published`, `collection_item.unpublished` and `collection_item.deleted`,
   so draft saves don't trigger builds. Build hooks can't check signatures, so keep the URL secret.
2. **Or verify first**: run this starter in server mode somewhere small with
   `LOOMWORK_BUILD_HOOK_URL` set, and point the webhook (with a secret) at its `/api/revalidate`.
   It checks the HMAC signature and only then calls the build hook.

### Server mode: preview and revalidation

With `LOOMWORK_ADAPTER=node`:

- **Preview**: set your preview URL to `https://your-site/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about`.
  The route checks the secret and sets an httpOnly cookie holding an HMAC (never the secret or the
  key). While it's set, pages fetch drafts with `preview=1` and the write key on the server, skip
  the cache, add `noindex` and show a banner with **Exit preview** (`/api/exit-preview`).
- **Revalidation**: a webhook to `/api/revalidate` is verified (`X-CMS-Signature`, HMAC-SHA256 of
  `{timestamp}.{raw body}`, constant-time, 5-minute window), then the in-memory cache is cleared
  so the next request renders fresh content.

For other adapters (`@astrojs/netlify`, `@astrojs/vercel`, `@astrojs/cloudflare`), swap the
adapter in `astro.config.mjs`; the routes are the same.

## Members-only content

Loomwork can restrict pages, posts and collection items to visitors who hold an access tag
([guide](https://www.loomwork.link/docs/members-only-content/)). This starter renders public content and does not
sign visitors in. To add a members' area:

1. Sign visitors in your own way, and keep each visitor's id and access tags in a server-side session or a signed,
   HTTP-only cookie.
2. Put the environment's visitor signing secret (Admin UI → Settings → Visitor access) and its environment id in
   server-only settings (`LOOMWORK_VISITOR_SECRET`, `LOOMWORK_VISITOR_AUDIENCE`; never a `PUBLIC_` variable).
3. In a page rendered on demand (`export const prerender = false`), sign a token per request and read with it:

   ```ts
   import { signVisitorClaims } from '@loomwork-cms/client';
   const claims = await signVisitorClaims({ secret, audience, subject: user.id, tags: user.tags });
   const page = await cms.withVisitor(claims).pages.getOrNull('guide', Astro.params.slug!);
   Astro.response.headers.set('Cache-Control', 'private, no-store');
   ```
4. Never prerender or cache what was read with a visitor's token, and send `Cache-Control: private, no-store` on
   those pages. Public pages can stay cached: they never hold restricted content.

Images and files stay public. Restricting a page does not restrict its media.

## Tests

```bash
pnpm --filter @loomwork-cms/starter-astro test           # unit tests: six of the sample sets via the container API
pnpm --filter @loomwork-cms/starter-astro build && pnpm --filter @loomwork-cms/starter-astro start &
SMOKE_BASE_URL=http://localhost:4101 SMOKE_SCAN_DIR=dist LOOMWORK_PREVIEW_TOKEN=… \
  pnpm --filter @loomwork-cms/starter-astro test:smoke
pnpm --filter @loomwork-cms/starter-astro screenshots    # light/dark, desktop/mobile → screenshots/
```

The smoke test is the same for both modes; in the default mode the preview and webhook checks are
skipped. It also checks `/contact`, `/privacy`, the footer links, the demo banner (when on) and the
form routes. `tests/unit/launch.test.ts` (shared with the Next.js starter) covers demo notices, the
form state machine and markup, the submit proxy, analytics providers and consent, and the privacy page.

## Deploy

- **Static hosts (Netlify, Cloudflare Pages, Vercel, Azure Static Web Apps, GitHub Pages, S3…):**
  build command `pnpm --filter @loomwork-cms/starter-astro build`, output `starters/astro/dist/client`,
  with `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, `SITE_URL`, `LOOMWORK_MEDIA_ORIGINS` and
  `LOOMWORK_DEMO` set at build time. Forms, `/privacy` and `/api/site-config` need the Node server:
  run it as well, or swap in your host's adapter (`@astrojs/netlify`, `@astrojs/vercel`,
  `@astrojs/cloudflare`) so those routes become functions. Netlify and Cloudflare Pages pick up
  `dist/client/_redirects`; on other hosts, add the redirects to their config.
- **Docker / Railway / Azure Container Apps / App Service / any Node host:**
  `docker build -f starters/astro/Dockerfile .` from the repository root; it listens on `$PORT`
  (default 4101). The image renders on request by default (no API access at build time); pass
  `--build-arg LOOMWORK_ADAPTER=static` with the API build args to prerender instead.
  The cache is per instance: with several replicas, send the webhook to each or lower
  `LOOMWORK_CACHE_TTL`.

Outside this monorepo, replace `"@loomwork-cms/client": "workspace:*"` with the published version.

## Deploy on Railway

[`railway.json`](railway.json) is the service's config as code: it builds this starter's `Dockerfile`, checks
`/robots.txt` before switching traffic and restarts on failure. In this repository set the service's config file
path to `/starters/astro/railway.json` and leave the root directory empty (the Dockerfile builds from the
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
| `LOOMWORK_MEDIA_ORIGINS` | where media is served from, if not the API's origin |
| `LOOMWORK_CACHE_TTL` | seconds pages stay cached in memory (default 300; the webhook clears the cache) |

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
