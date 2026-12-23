# Loomwork starter: Next.js

A complete website for any Loomwork environment, built with the Next.js App Router (Next.js 16,
React 19). It renders whatever content model you give it: home, landing and contact pages with
all the core section components, an FAQ page, a blog with categories, tags, authors and
pagination, any other page type and collection, and localized routes. Every `<head>` tag comes
from the API's resolved `seo` block.

- **ISR**: every page is prerendered at build time and refreshed in the background.
- **On-demand revalidation**: a signed Loomwork webhook refreshes changed pages immediately.
- **Draft preview** with Next.js draft mode; the write key never leaves the server.
- **Redirects** managed in Loomwork, applied in the proxy (Next.js 16's name for middleware).
- `robots.txt`, `sitemap.xml` (+ child sitemaps), `llms.txt`, `llms-full.txt` and `rss.xml`.
- Responsive, lazy-loaded images via `next/image`, light and dark mode, WCAG AA contrast, no CSS framework.

![Home page](screenshots/home-desktop-light.jpg)

## Quick start

Needs Node 22 or later, pnpm and, for the demo stack, Docker.

```bash
# 1. At the repository root: install, then start the demo stack with a sample set (needs Docker)
pnpm install
pnpm demo ember-and-oak   # API http://localhost:3960, Admin UI http://localhost:3961; writes the keys to .env.demo

# 2. Give the starter its settings: it reads starters/nextjs/.env.local, not .env.demo
cp starters/nextjs/.env.example starters/nextjs/.env.local
#    Open .env.demo and paste its LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN into starters/nextjs/.env.local.
#    LOOMWORK_API_URL is already http://localhost:3960 there.

# 3. Run it
pnpm --filter @loomwork-cms/starter-nextjs dev   # http://localhost:4100
```

`pnpm --filter @loomwork-cms/starter-nextjs build && pnpm --filter @loomwork-cms/starter-nextjs start` runs
the production build on the same port.

## Environment variables

| Variable | Required | What it's for |
|----------|----------|---------------|
| `LOOMWORK_API_URL` | yes | The API's base URL, e.g. `https://cms.example.com` |
| `LOOMWORK_READ_TOKEN` | yes | An environment **read** key, for published content |
| `LOOMWORK_PREVIEW_TOKEN` | for preview | An environment **write** key, used only on the server while draft mode is on |
| `LOOMWORK_PREVIEW_SECRET` | for preview | The secret your preview links carry |
| `LOOMWORK_WEBHOOK_SECRET` | for revalidation | The secret set on the Loomwork webhook |
| `SITE_URL` | yes | This site's public URL |
| `LOOMWORK_MEDIA_ORIGINS` | | Media origins the image optimiser may fetch (default: the API's origin) |
| `LOOMWORK_ALLOW_LOCAL_IMAGES` | | `true` to optimise images from private addresses (local demo only) |
| `LOOMWORK_IMAGES_UNOPTIMIZED` | | `true` to serve media straight from storage, without the image optimiser: for setups where the server can't reach the media host (such as the local showcase, where media is on the host's `localhost`). Read at build time |
| `LOOMWORK_REVALIDATE` | | Seconds before cached API responses are refreshed (default 3600) |
| `LOOMWORK_PAGE_TYPES`, `LOOMWORK_COLLECTIONS` | | Extra page types or collections, if discovery misses one |
| `LOOMWORK_PRERENDER` | | `false` to skip prerendering at build time |
| `LOOMWORK_API_INTERNAL_URL` |  | The API's private address for server-to-server calls at run time (builds still use `LOOMWORK_API_URL`). Lets the API tell your site's server from other callers |
| `LOOMWORK_ADMIN_ORIGIN` |  | The Admin UI's origin, allowed to show this site in its preview frame (CSP `frame-ancestors`), e.g. `https://cms.example.com` |
| `LOOMWORK_TRUSTED_PROXY_HOPS` |  | How many reverse proxies add to `X-Forwarded-For` in front of this site (default 1). Used to find the visitor's IP for the per-visitor limits on forms and commerce |
| `LOOMWORK_TRUST_CF_CONNECTING_IP` |  | `true` only behind Cloudflare: take the visitor's IP from `CF-Connecting-IP` (default off) |
| `KEEP_ALIVE_TIMEOUT` |  | Milliseconds the server keeps an idle connection open (default 65000 in the Docker image, longer than the proxy in front; set by the Dockerfile and read by the Next.js server) |

None of these are `NEXT_PUBLIC_` variables: they stay on the server.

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
  storage as it is read (`form-result.ts`, `form-result-dom.ts`; `src/components/FormResult.tsx` in the root layout starts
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
and variants (prices in minor units, one currency per cart), and under **Settings → Commerce** enable Stripe, PayPal,
Shopify and/or Amazon Pay with their test or live credentials. The site detects the catalog from
`GET /v2/commerce/products/` and then shows "Shop" in the navigation and a cart link with a badge in the header.
Without a catalog, `/shop` URLs keep rendering whatever content the CMS has there.

| Route | What |
|---|---|
| `/shop` | Listing with a category filter (`?category=`) and pagination (`?page=`) |
| `/shop/<slug>` | Product: gallery, variant picker (options → variant, price, compare-at price, availability), quantity, add to cart, related products, `Product` + `Offer` JSON-LD per variant |
| `/shop/cart` | The cart: quantities, removal, problems (unknown, archived, out of stock, quantity, mixed currency), subtotal, one checkout button per enabled provider |
| `/shop/thanks` | Polls the order status until paid or failed, then empties the cart |
| `/api/commerce/quote`, `checkout`, `paypal-capture`, `order-status` | The site's own routes; they call `/v2/commerce/…` with the server-held key |

- **Cart:** kept in the browser's `localStorage` (`loomwork_cart`; strictly functional and listed on the privacy
  page). Every change is re-priced by the CMS (`POST /v2/commerce/quote/`); client prices are never trusted.
- **Checkout:** happens on the provider's hosted page, so card data never touches the site. Stripe and Shopify
  redirect; PayPal's JS SDK and Amazon Pay's `checkout.js` are loaded from the providers only after the visitor
  picks them (PayPal captures through `/api/commerce/paypal-capture`). Success returns to `/shop/thanks`, cancel to
  `/shop/cart`.
- **Test mode and demos:** when the CMS reports `test_mode`, the cart shows the providers' test instructions (Stripe
  card 4242 4242 4242 4242 with any future date and CVC; PayPal and Amazon Pay sandbox buyers; Shopify development
  store test payments). With `LOOMWORK_DEMO=true` a demo store notice is shown, buy buttons lead to the shop instead
  of `/demo`, and checkout buttons are only rendered (and the checkout route only works) while the CMS is in test
  mode, so a demo can never take a real payment.
- **Analytics:** `view_item`, `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout` and `purchase` go to
  every enabled provider: GA4 ecommerce events and parameters, the same under `ecommerce` for Google Tag Manager,
  PostHog's ecommerce names (Product Added, Order Completed, …) and Plausible events with revenue on purchases.
- **Content Security Policy:** this starter sends none by default. If you add one, Stripe and Shopify need nothing
  (they redirect); PayPal needs `www.paypal.com` and `www.sandbox.paypal.com` (script, frame, connect) and
  `www.paypalobjects.com` (img); Amazon Pay needs `static-na|eu|fe.payments-amazon.com`. `commerceCspSources()` in
  `src/lib/loomwork/commerce.ts` lists them.

The logic lives in the shared core (`src/lib/loomwork/commerce.ts`, `commerce-html.ts`, `commerce-dom.ts`); the
Next.js pieces are `src/app/[lang]/shop/[[...rest]]/page.tsx`, `src/lib/shop-route.ts`, `src/components/Shop.tsx` and
`src/app/api/commerce/*`.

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
  image. `src/components/Lightbox.tsx` (a client component in the root layout) starts the viewer once; it listens on the document, so it keeps working after client-side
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

Read keys can't see schemas, so the starter discovers the content model (`src/lib/loomwork/site-index.ts`):

- **Page types**: `home`, `landing-page` and `contact-page`, plus every type in use among published pages.
- **Collections**: those listed in the sitemap index, in the site's llms.txt settings, and `faqs`.
- **URLs**: each item's resolved `seo.url`, which follows its type's `url_pattern`. Collections whose
  pattern has no `#fragment` get detail pages and an index at their common parent path (or the
  items are listed under a page that already lives there). Others are listed at `/collections/<key>`.
- **Field types** are inferred from values (`src/lib/loomwork/content.ts`): images, rich text, dates,
  numbers, booleans, links, lists, references (numeric collection ids and page references become
  cards), repeaters, components and nested component pickers.

The 8 core section components (`rich_text`, `feature_grid`, `image_text`, `gallery`, `stats`,
`quote`, `cta_banner`, `faq_list`) have their own layouts in `src/components/Sections.tsx`. Any other
component is rendered from its fields; add a `case` there to give it a custom layout.

`src/lib/loomwork/` is framework-neutral (the Astro starter shares it); `src/components/` and
`src/app/` are the Next.js parts.

### Routes

| Path | What |
|------|------|
| `/` and `/<slug>` | Home, landing and contact pages, and other page types at their `url_pattern` |
| `/<posts base>` | Blog index (`/journal`, `/blog`… from the site's post `url_pattern`), `/page/2`… |
| `/<posts base>/<slug>` | Post: body, featured image, author card, categories, tags, related posts |
| `/<posts base>/category/<slug>`, `/tag/<slug>`, `/author/<slug>` | Filtered listings |
| `/faq` | The FAQ landing page, or a page built from the `faqs` collection |
| Collection paths, e.g. `/shop/<slug>` | Collection items and indexes |
| `/fr/…` | Translated pages and posts, for each non-default locale with content |
| `/robots.txt`, `/sitemap.xml`, `/sitemaps/<name>.xml`, `/llms.txt`, `/llms-full.txt` | From the API |
| `/rss.xml` | Built from the latest posts |
| `/api/preview`, `/api/exit-preview`, `/api/revalidate` | Draft mode and webhooks |
| `/contact`, `/forms/<key>` | The CMS contact form, and any other published form |
| `/privacy`, `/demo` | The privacy page, and where demo buy/book/sign-up buttons lead |
| `/api/forms/<key>`, `/api/forms/<key>/events`, `/api/site-config` | Form proxy (definition, submit, view/start events) and the public run-time config |
| `/favicon.ico` | Redirects to the icon the pages name (`src/app/icon.svg`) |

Default-locale URLs have no prefix; the proxy rewrites them to the `src/app/[lang]` tree, so `<html lang>`
is always right.

`/privacy`, `/demo`, `/forms/<key>` and the shop exist in the default locale only. Links to them from a page in
another locale have no locale prefix, and those pages show no language switcher (`defaultLocaleOnly` in
`src/lib/loomwork/paths.ts`).

A missing page answers 404 with the title "Page not found | <site>" (`src/app/[lang]/not-found.tsx`). Next.js
sends an empty document body for a `notFound()` and the browser renders the page, so the heading and the link
home need JavaScript.

### SEO

`generateMetadata` maps the item's `seo` block to Next.js metadata (`src/lib/metadata.ts`): title,
description, robots, canonical, hreflang alternates, Open Graph (including article dates and
author) and X card. JSON-LD nodes are rendered in the page with `safeJsonLd`. Listing pages the
site builds itself (blog index, taxonomy, collection indexes) get the same kind of block, built from
the site settings (`GET /v2/seo/site/`). Nothing is hard-coded.

Canonical and Open Graph URLs use the environment's `base_url` from the site settings, so set it
to your production domain.

### Preview

1. In Loomwork, set your preview URL to `https://your-site/api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about`.
2. The route checks the secret, turns on draft mode (a cookie) and redirects to the path.
3. While draft mode is on, every request fetches with `preview=1` and the write key, without
   caching, adds `noindex` and shows a banner with an **Exit preview** link (`/api/exit-preview`).

The write key is only read in `src/lib/cms.ts`, which is `server-only`; the smoke test checks that
it appears in no HTML or bundle.

### Members-only content

Loomwork can restrict pages, posts and collection items to visitors who hold an access tag
([guide](https://www.loomwork.link/docs/members-only-content/)). This starter has a working example, off until you
set it up:

| Variable | |
|---|---|
| `LOOMWORK_VISITOR_SECRET` | The environment's visitor signing secret (Admin UI → Settings → Visitor access). Server side only |
| `LOOMWORK_VISITOR_AUDIENCE` | The environment id shown beside the secret |
| `DEMO_MEMBER_PASSPHRASE` | **Demo sign-in:** a shared passphrase, 12 characters or more, that signs anyone in |
| `DEMO_MEMBER_TAGS` | The tags the demo sign-in gives (default `members`) |

- `/members` signs in and lists what the visitor's tags open. **The sign-in is a demo**, not for production: one
  passphrase for everyone, and no limit on guesses. Replace
  `src/app/api/members/sign-in/route.ts` with your real one: decide who the visitor is and which tags they hold,
  then set the session cookie as that route does.
- `src/lib/members.ts`: the session (a signed, HTTP-only cookie) and the token signed for the API on each request.
- `src/proxy.ts` sends a request that carries the member cookie to `src/app/[lang]/members-view/`, which renders
  the same site for that visitor, on every request, with nothing cached. Everyone else gets the statically cached
  pages, which never hold restricted content. A stale cookie, or a token the API refuses (the secret was
  replaced: update `LOOMWORK_VISITOR_SECRET`), gets the public page. Any request with a cookie of that name is
  rendered per request, so put your usual rate limiting in front of the site.
- Never read with a visitor's token in code that is cached or prerendered (`getPage` and friends in `src/lib/cms.ts`
  are): use `src/lib/members-content.ts`.
- Images and files stay public. Restricting a page does not restrict its media.

### Revalidation

Create a webhook in Loomwork (**Settings → Webhooks**) pointing at `https://your-site/api/revalidate`
with the events `page.all`, `post.all` and `collection_item.all` and a secret, and set the same
secret as `LOOMWORK_WEBHOOK_SECRET`.

The route verifies `X-CMS-Signature` (HMAC-SHA256 of `{timestamp}.{raw body}`, constant-time
compare, 5-minute window), expires the `loomwork` cache tag with `revalidateTag(tag, { expire: 0 })`
and calls `revalidatePath` for the changed item's pages and the shared layout. Pages are otherwise
refreshed after `LOOMWORK_REVALIDATE` seconds.

### Redirects

`src/proxy.ts` loads `GET /v2/seo/redirects/` (cached in memory for a minute), applies exact and
`*` wildcard redirects with their status, and answers `410 Gone` for removed pages.

## Tests

```bash
pnpm --filter @loomwork-cms/starter-nextjs test          # unit tests: six of the sample sets, no API needed
# smoke test: against a running production build and the live demo API
pnpm --filter @loomwork-cms/starter-nextjs build && pnpm --filter @loomwork-cms/starter-nextjs start &
SMOKE_BASE_URL=http://localhost:4100 SMOKE_SCAN_DIR=.next LOOMWORK_PREVIEW_TOKEN=… LOOMWORK_WEBHOOK_SECRET=… \
  pnpm --filter @loomwork-cms/starter-nextjs test:smoke
pnpm --filter @loomwork-cms/starter-nextjs screenshots   # light/dark, desktop/mobile → screenshots/
```

The unit tests also cover the launch features (`tests/unit/launch.test.ts`, shared with the Astro
starter): demo notices and titles, the form state machine and markup, the submit proxy and its error
mapping, analytics provider selection, consent gating and `track()`, and the privacy page. The smoke
test checks `/contact`, `/privacy`, the footer links, the demo banner (when on) and the form routes.

The unit tests build every route of six of the sample sets from `samples/` (built packages in
`samples/dist/`, created on demand) and render them. The smoke test fetches the home page, a landing
page, the blog, a post, FAQ, contact, a collection item, `/fr`, robots.txt, the sitemaps and llms.txt,
and checks status, `<title>`, canonical, `og:image`, JSON-LD and that the write key is nowhere in
the output.

## Deploy

- **Vercel**: import the repository, set the root directory to `starters/nextjs` and add the
  environment variables. ISR, draft mode and the proxy work as-is.
- **Netlify**: the Next.js runtime supports ISR, `revalidateTag`/`revalidatePath` and draft mode;
  set the base directory to `starters/nextjs`.
- **Docker / Azure Container Apps / App Service / any Node host**: build the image from the
  repository root with `docker build -f starters/nextjs/Dockerfile .`. It runs the standalone server
  on `$PORT` (default 4100), so it runs as-is on Railway. The ISR cache lives on the container's disk: with several replicas, configure a
  shared [cache handler](https://nextjs.org/docs/app/api-reference/config/next-config-js/incrementalCacheHandlerPath)
  or send the webhook to each instance.
- **Cloudflare**: use the OpenNext Cloudflare adapter.

Outside this monorepo, replace `"@loomwork-cms/client": "workspace:*"` with the published version.

## Deploy on Railway

[`railway.json`](railway.json) is the service's config as code: it builds this starter's `Dockerfile`, checks
`/robots.txt` before switching traffic and restarts on failure. In this repository set the service's config file
path to `/starters/nextjs/railway.json` and leave the root directory empty (the Dockerfile builds from the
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
| `LOOMWORK_PRERENDER` | `true` to prerender at build time (the build then needs the API; the variables above are passed as build args) |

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
