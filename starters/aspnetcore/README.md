# Loomwork starter: ASP.NET Core

A complete website for any Loomwork environment, built with ASP.NET Core Razor Pages and the
[`Loomwork.Client`](../../packages/dotnet/) .NET client. It reads the content model at runtime, so it
renders every sample set (and your own content) without code changes. The project builds for two target
frameworks, `net8.0` and `net11.0`, and has no Node build step: the CSS is one plain file.

**What you need:** the .NET 11 SDK. It builds both targets, and `pnpm starter:aspnetcore`, the tests and the
Dockerfile use `net11.0`. To *run* the `net8.0` build you also need the .NET 8 runtime (or pass the Dockerfile's
.NET 8 build arguments, see [Deploy](#deploy)).

![Home page, light](screenshots/home-desktop-light.jpg)

## Quick start

```bash
pnpm demo northlight-studio  # from the repository root: the demo stack (API on :3960) with a sample set, writes .env.demo
pnpm starter:aspnetcore      # http://localhost:4300 (or: cd starters/aspnetcore && dotnet run --project src/Loomwork.Starter -f net11.0)
```

`pnpm demo <set>` starts a separate demo stack (needs Docker) on its own ports, API `http://localhost:3960` and
Admin UI `http://localhost:3961`, so it does not clash with the product stack from `docker compose up`, whose API
is on `http://localhost:3800`. Examples in this README that use `:3960` mean the demo stack; `:3800` means the
product stack. Without `LOOMWORK_API_URL` the site assumes `http://localhost:3960`.

When run from source the site reads, in order (the first value wins): real environment variables, a `.env` in the
current folder, `src/Loomwork.Starter/.env`, `starters/aspnetcore/.env`, then the demo stack's `.env.demo` at the
repository root. For your own environment, copy `.env.example` to `.env` and fill it in.

Pick the target framework with `-f net11.0` or `-f net8.0`; the project builds for both.

## Environment variables

| Variable | Required | Purpose |
|----------|----------|---------|
| `LOOMWORK_API_URL` | yes | API base URL, e.g. `https://cms.example.com` |
| `LOOMWORK_API_INTERNAL_URL` | no | The API's private address for the site server's own calls (for example the internal hostname on the same host or network). Browsers and the Content-Security-Policy keep using `LOOMWORK_API_URL` |
| `LOOMWORK_READ_TOKEN` | yes | A read key of the environment to show |
| `LOOMWORK_PREVIEW_TOKEN` | for preview | A **write** key, used only on the server for draft preview |
| `LOOMWORK_PREVIEW_SECRET` | for preview | Shared secret for `/api/preview` |
| `LOOMWORK_WEBHOOK_SECRET` | for revalidation | The secret of the webhook that calls `/api/revalidate` |
| `SITE_URL` | no | Public URL of the site. Defaults to the base URL in **Settings → SEO**. When it differs, robots.txt, sitemaps, llms.txt and RSS are rewritten to it |
| `LOOMWORK_DEMO` | no | `true` for a public demo: a compact high-visibility demo bar, a fixed "SAMPLE SITE" badge, fictitious-content notes, `(Loomwork demo)` titles, `/demo` and a "More demos" footer list (see [Demo mode](#demo-mode)) |
| `LOOMWORK_FORM_FILES` | no | What a form's file fields do: `upload` (the file is uploaded to the CMS and is the field's answer), `demo` (a file picker for demonstration: the file goes nowhere) or `off` (a note; nothing is taken). Unset: `upload`, and `off` on a demo site (`LOOMWORK_DEMO=true`), which takes files only when this says `upload`. Any other value is `off` |
| `LOOMWORK_DEMO_FILES` | no | `true` means `LOOMWORK_FORM_FILES=demo`, whatever that variable says (it keeps the meaning it had): a form's file fields show a real file picker, for demonstration. The chosen file never leaves the browser and nothing is sent for the field; a required file field still stops the form. Not tied to `LOOMWORK_DEMO`. Unset: a note in place of the picker |
| `LOOMWORK_DEMO_LINKS` | no | The footer's "More demos" list: `Label\|https://url,Label\|https://url`. Defaults to the Loomwork showcase demos, without this site |
| `TURNSTILE_SITE_KEY` | no | Cloudflare Turnstile site key (public). The widget appears on the last step of forms. The secret belongs on the CMS API (`TURNSTILE_SECRET_KEY`) |
| `LOOMWORK_EMBED_HOSTS` | no | Comma-separated host names whose `<iframe>` players are kept in rich text and allowed by the Content-Security-Policy `frame-src` (https only). Default: `www.youtube.com,www.youtube-nocookie.com,player.vimeo.com` |
| `LOOMWORK_TRUSTED_PROXY_HOPS` | no | How many reverse proxies sit in front of the site (default `1`). Sets how far `X-Forwarded-For` / `X-Forwarded-Proto` are trusted, so the visitor's address sent to the CMS API for rate limits (forms, commerce) is the real one |
| `LOOMWORK_TRUST_CF_CONNECTING_IP` | no | `true` to take the visitor's address from `CF-Connecting-IP`. Only when every request reaches the site through Cloudflare; off by default |
| `LOOMWORK_SITE_ID` | no | Sent with every analytics event as the `site` property (for example `agency`); demos also leave the demo with this subdomain out of "More demos" |
| `POSTHOG_KEY`, `POSTHOG_HOST` | no | PostHog, cookieless. Host defaults to `https://us.i.posthog.com` |
| `GA4_MEASUREMENT_ID` | no | Google Analytics 4 (`G-…`). Loads only after cookie consent |
| `GTM_CONTAINER_ID` | no | Google Tag Manager (`GTM-…`). Loads only after cookie consent |
| `PLAUSIBLE_DOMAIN`, `PLAUSIBLE_SRC` | no | Plausible, cookieless. `PLAUSIBLE_SRC` for a self-hosted script (default `https://plausible.io/js/script.js`) |
| `PORT` | no | Port to listen on (Railway and similar hosts set it). Otherwise `ASPNETCORE_HTTP_PORTS` / launch settings apply |

Every launch setting is optional: unset means the feature is off. The site refuses to start when
`LOOMWORK_PREVIEW_SECRET` or `LOOMWORK_WEBHOOK_SECRET` contains `change-me`; leave them empty to turn preview or
revalidation off.

`Starter:CacheSeconds` (300), `Starter:SeoFileCacheSeconds` (3600) and `Starter:PostsPerPage` (9) are in
`appsettings.json` (or `Starter__CacheSeconds` and so on as environment variables).

## What it renders

Everything comes from content; nothing is specific to one sample set.

| Path | Content |
|------|---------|
| `/` | The `home` page |
| Page type `url_pattern`s (`/{slug}`, `/brew-guides/{slug}`, …) | Landing pages, contact pages and any other page type. `home`, `landing-page` and `contact-page` get a hero, contact details and form, and their `sections`; other page types are rendered field by field from the schema |
| Posts `url_pattern` from site settings (`/journal/{slug}`) | Post: body, featured image, author card, categories, tags, related posts |
| Its prefix (`/journal`) | Blog index with pagination (`?page=2`), category filter, tag list |
| `/journal/category/{slug}`, `/journal/tag/{slug}`, `/journal/author/{slug}` | Filtered lists; author pages with bio |
| Collection `url_pattern`s with a placeholder (`/shop/{fields.slug}`) | Collection item pages |
| Their prefix (`/shop`) | The collection's items, under the CMS page at that path if there is one |
| `/collections/{key}` | Any collection, including ones without item pages (shown in full, with `#slug` anchors) |
| The faqs collection's path (`/faq`) | The CMS page there, or a generated FAQ grouped by topic (with `FAQPage` JSON-LD) |
| `/{locale}/…` | The same for every non-default locale in the site settings (`/fr/`), with a language switcher |
| `/robots.txt`, `/sitemap.xml`, `/sitemaps/*.xml`, `/llms.txt`, `/llms-full.txt`, `/rss.xml` | Passed through from the API |
| `/contact` | The CMS form `contact` (or a built-in name, email and message form), inside the CMS contact page when there is one. See [Forms](#forms) |
| `/forms/{key}` | Any published CMS form |
| `/privacy` | A privacy page built from what is enabled (a CMS page at `/privacy` wins, except on demos) |
| `/demo` | Demos only: where buttons that would buy, book or sign up lead |
| `/consent` (POST) | The analytics-cookie choice, when GA4 or GTM is on |
| `/api/preview`, `/api/preview/exit`, `/api/revalidate`, `/healthz` | Preview, revalidation, health |

Navigation is built from content: home, the landing pages, the blog, the FAQ and the contact pages.

### How rendering works

- `Cms/CmsData.cs` loads the site settings (`/v2/seo/site/`), the schema (the admin page type and collection list
  routes, which accept a read key as a viewer), the media library (for image sizes) and content.
- `Cms/RouteIndex.cs` builds the path → content map from each type's `schema.seo.url_pattern`.
- `Rendering/` holds the schema-driven renderers: `PageRenderer` (hero, contact block, fields in schema order),
  `SectionRenderer` (the eight core section components have their own markup; any other component is rendered
  from its schema), `FieldRenderer` (one renderer per field type: short_text, long_text, wysiwyg, number, date,
  dropdown, boolean, media, reference, repeater, component, component_picker) and `ReferenceExpander`, which
  resolves references, including those inside sections, into cards.
- Without the schema the renderers fall back to guessing field types from values.
- Rich text (wysiwyg fields, post bodies, FAQ answers, product descriptions) is sanitized before it is output:
  every renderer goes through `SafeHtml.Rich` / `SafeHtml.Sanitize` (`Rendering/SafeHtml.cs`). Formatting, links,
  images, figures and tables stay; scripts, styles, event handlers, forms and `javascript:` / `data:` URLs are
  removed. An `<iframe>` stays only when it points, over https, at a host in `LOOMWORK_EMBED_HOSTS` (by default
  the YouTube and Vimeo players).

Restyle in `wwwroot/css/site.css`: colours and spacing are custom properties at the top, and light and dark
mode follow the system setting. Interface strings (English and French) are in `Rendering/Strings.cs`.

## Site themes

A site's look is content: `theme` in its site settings (Settings → Theme in the Admin UI, spec 060) sets the
colour mode, a light and a dark palette, two fonts, and the header, hero, card, button, corner and spacing variants.
Without a theme the site looks exactly as `wwwroot/css/site.css` draws it.

- **Core.** `Theming/SiteTheme.cs` is a C# port of the JavaScript starters' `theme.ts`, with the same results:
  `SiteTheme.Resolve(site.theme)` validates the setting, fills gaps from the defaults and nudges any colour pair
  below WCAG AA (text on background and surface, `on_primary` on primary, muted on background) until it passes;
  the adjustments are logged once each in Development. `SiteInfo.Theme` holds the result.
- **Page.** `Pages/Shared/_Layout.cshtml` puts `data-lw-theme` and `data-theme-header|hero|cards|buttons|radius|
  density|mode` on `<html>`, sets the `color-scheme` and `theme-color` meta tags, preloads the two font files that
  matter, and links two stylesheets: `/theme.css?v=<hash>` (the `@font-face` rules and the `--lw-*` tokens for both
  schemes, from `Theming/ThemeEndpoints.cs`; ETag, a year's caching for the hashed URL) and
  `wwwroot/css/theme.css` (maps site.css's variables onto the tokens and draws every variant). The theme is never
  an inline style, so the Content-Security-Policy is unchanged.
- **Manifest.** `/manifest.webmanifest` takes the site name, logo and the theme's background colour.
- **Fonts.** The 16 SIL OFL families a theme can use are self-hosted from `wwwroot/fonts` (latin, 400/600/700
  where the family has them, each family's licence alongside; about 1 MB, committed, so `dotnet run` and the
  Dockerfile need nothing else). A page loads only the families its theme names. To refresh them from the
  `@fontsource` packages: `pnpm install`, then `node starters/aspnetcore/scripts/vendor-fonts.mjs`.
- **Variants.** CSS only, keyed on the `data-theme-*` attributes; the markup is the same for every theme. The
  minimal header keeps the menu button at every width; centred and masthead headers move the links under the
  wordmark. The demo bar and SAMPLE SITE pill keep Loomwork's yellow whatever the theme.

## Notification banners

Banners from the site settings (`site.banners`, spec 061) show directly under the demo bar and above the header:
site-wide (minus `exclude_paths`) or only on `paths` (exact, or a prefix such as `/blog/*`), inside their
`starts_at`/`ends_at` window, in their `locales`, with the locale's `translations`. Several stack in order.

- **Logic.** `Rendering/Banners.cs` is the C# port of the JavaScript starters' `banners.ts` (`Banners.Active`,
  the markup in `Banners.BlockHtml`, the cache helpers); `BannerTests` pins markup the TypeScript core produced.
  `PageShell.Banners` holds the page's banners and `_Layout.cshtml` renders them.
- **Browser.** `wwwroot/lw-banners.js` (loaded in `<head>` only when the page has banners, not async, same origin)
  hides dismissed banners and collapses collapsed ones before they are painted and handles the buttons. Choices
  are kept in `localStorage` under the banner's id and `updated_at` (an edited banner shows again); no cookies.
  Without JavaScript a banner simply shows and its buttons stay hidden. `wwwroot/css/banners.css` styles them
  with the theme's `--lw-banner-<tone>-bg|fg|accent` tokens (contrast-checked in `Theming/SiteTheme.cs`). Both
  files are copies of the shared core's; tests fail when they differ.
- **Timing.** The API returns the banners active now and `banners_next_change_at`; the cached site settings and
  rendered pages expire at that time (at least one second), so a scheduled banner starts and ends on time.

## Social links and sharing

Spec 062. The site's profiles (`site.social`) show as an icon-and-label list in the footer (in the site's own
column, with `rel="me noopener"` and an accessible name per link; nothing when the list is empty) and in any
`social_links` section (its own `links`, `network` or the older `platform`, site paths allowed; the site's
profiles when it has none). Posts get a share bar after the body, and pages, collection items and products do
too when `site.sharing.enabled_on` includes `pages`, `items` or `products` (the home page never does).

- **Logic.** `Rendering/Social.cs` and `Rendering/SocialIcons.cs` are the C# port of the JavaScript starters'
  `social.ts` and `social-icons.ts`; `SocialTests` compares the markup with `Fixtures/social-ts.json` (produced by
  the TypeScript core) and the icon paths with `social-icons.ts`. Icons are inline SVG (Simple Icons, CC0-1.0, and
  line icons drawn for Loomwork).
- **What is shared.** The canonical URL of the page's SEO block, else the site's `base_url` plus the path; never
  the address the page was requested on (tunnels, previews). Share links are built on the server; no third-party
  scripts.
- **Browser.** `wwwroot/lw-share.js` (deferred, only on pages with a share bar) shows "Copy link" and the device's
  share sheet where supported and reports a `share` event through `window.loomworkTrack` (with its consent).
  It and `wwwroot/css/social.css` are copies of the shared core's; tests fail when they differ.
- **Head tags.** Posts render the API's `article:*` tags; product pages take `og:type=product`, the image and
  `product:price:*` from the product's resolved `seo` (`ShopRules.ProductSeo`).

## Lightbox

Content images open in a lightbox: a modal `<dialog>` with the image fitted to the screen, its caption (the
figure's `figcaption`, else the alt text, plus a credit when there is one), "3 of 8" and Previous/Next within a
group, and zoom. The browser code is `wwwroot/js/lightbox.js` (plain JavaScript, no dependencies, no build step; the
same behaviour as the JavaScript starters' `lightbox.ts`), loaded as an external `defer` script from
`Pages/Shared/_Layout.cshtml`, so the Content-Security-Policy stays as strict as before. The styles are the
`.lw-lightbox` rules at the end of `wwwroot/css/site.css`; the server markup comes from `Rendering/Lightbox.cs`.

- **Which images.** Images in rich text (wysiwyg fields, rich-text and image-and-text sections, post bodies), image
  and gallery fields and sections, repeaters (steps), a collection item's main image, post featured images, contact
  maps, product galleries and image cards that don't link anywhere. Not: page hero images, icons, logos, avatars and
  portraits, quote images, decorative images (`alt=""`), images inside links, and images that aren't meaningfully
  larger (1.25×) than they are shown.
- **Galleries.** Every image of a gallery (a multi-image media field or a gallery section, never a logo grid) enlarges
  whatever its alt text, unless it is smaller than 240 px, and the gallery browses as one group
  (`Lightbox.GalleryLink(imgHtml, url, alt, title, index, count, ctx)`). Alt text comes from a parallel list beside
  the field (`gallery_alt`, `images_alt`, `photos_alt`: one entry per image; never shown as a field); without it the
  caption is "<title> — photo 2 of 5" (the item's title or the section heading), so it is never empty. In the
  browser, images inside `.gallery`, `.gallery-grid` or `[data-lightbox-group]` need no alt text either.
- **Progressive enhancement.** The server wraps each eligible image in `<a href="<full image>" data-lightbox="auto">`
  (`Lightbox.Link(imgHtml, url, alt, ctx)`, and `Lightbox.WrapHtmlImages(html)` for rich text, which links each image
  to its largest `srcset` candidate), so without JavaScript the link opens the image. `lightbox.js` starts on
  `DOMContentLoaded` and listens on the document.
- **Opt in or out.** Add `data-lightbox` to an image (in rich text or your own markup) to always allow it,
  `data-no-lightbox` to an image or any container to leave it out, or `data-lightbox-scope` to a container to
  enlarge every image with alt text inside it. In a renderer, `Lightbox.Link(..., always: true)` opens a diagram or
  screenshot whatever its size.
- **Groups.** Previous/Next browse the links inside the closest `data-lightbox-group` container (a gallery, a
  product), else the same `<article>`, else the page; links with the same `data-lightbox-group="name"` form a group
  wherever they are (`Lightbox.Link(..., group: "name")`).
- **Keyboard and touch.** ←/→ browse (Home/End jump), Esc or the Close button closes, the backdrop closes, focus
  returns to the image you opened. Double-click, double-tap, Z or the Zoom button zoom to 2× (or the natural size if
  smaller) at the pointer; drag or use the arrow keys to pan while zoomed. Swipe left or right to browse; pinch-zoom
  is left to the browser. The page doesn't scroll while it is open, and `prefers-reduced-motion` turns off the
  fade and zoom animation.

## Forms

`/contact` renders the CMS form `contact` and `/forms/{key}` any other published form (the form builder, spec 053).
Forms render on the server, one step at a time, with native, accessible controls for every field type: text, email,
phone, URL, number, date, time, single and multiple choice, dropdown, yes/no, rating, NPS, scale, consent, name,
address, read-only calculations, hidden fields filled from the query string (`?utm_source=…`), and statements,
headings and sections. File fields take a file where the site takes files (see **Files** below); with
`LOOMWORK_FORM_FILES=off` or `demo` they show a note or a demonstration picker, and a required file field then stops the
form with a message that it can't be sent from the site.

- **Engine:** `Forms/` is a C# port of the TypeScript engine in `packages/forms` (conditions with every operator,
  `all`/`any` nesting, `$score` and `$hidden.*`; cascading `show_if`; steps and forward jumps; scoring; safe
  calculation formulas, parsed without eval; endings) with the same validation messages. `FormEngineTests` and
  `FormulaTests` mirror the TypeScript tests case by case. The API validates again with the TypeScript engine.
- **Flow:** each step posts to the page. The answers so far travel in a hidden field encrypted and signed with ASP.NET
  Data Protection, so they can't be read or changed in the browser. Back keeps answers. Errors appear in a summary
  at the top (focused, linking to each field) and next to each field (`aria-describedby`). Next comes first in the
  markup, so Enter continues. Every POST carries an antiforgery token, and form pages are never output-cached.
- **Files** (`LOOMWORK_FORM_FILES=upload`, the default on a site that is not a demo): a file field is a file input
  and the form posts as multipart. The page's post handler uploads the file of each file field of the step with
  `Forms.UploadFileAsync` (the server's read key and the visitor's address, as for a submission) before it checks
  the step, and keeps the upload's object (`id`, `name`, `size`, `type`, `url`) as the field's answer in the encrypted
  state, so it survives the steps that follow and cannot be made up in the browser. The page names an attached file
  ("Attached: cv.pdf (244 KB). Choose another file to replace it.") and never shows or links its address. A refusal
  (too large, a type the field does not accept, too many uploads, storage unavailable) is an error at the field, in
  plain words, and the other answers are kept. Bounds: a post may hold 10 MB for each file field of the form plus
  256 KB; a larger `Content-Length` is refused (413) before the body is read, and a body without a declared length
  is cut off by Kestrel's request limit and by the form reader while it streams; files beyond 64 KB are buffered to
  disk, not memory; one file per file field is read and every other file part is ignored. Put a proxy's own body
  limit in front for anything stricter. The antiforgery token is checked on every post, after the bound
  (`Pages/Form.cshtml.cs`, `Forms/FormFiles.cs`).
- **Sending:** the last step shows the Turnstile widget (when `TURNSTILE_SITE_KEY` is set and the form asks for it),
  then calls `Forms.SubmitAsync(key, new FormAnswersSubmission { … })` with the server's read key, the hidden
  values, the `started_token` and the Turnstile token. `422` field errors return the visitor to the step with that
  field; `403 TURNSTILE_FAILED`, `409 FORM_CLOSED` and `429` become plain-language messages (`Forms/FormSubmitter.cs`).
  The ending the API returns is shown in the response to the post (or followed, when it has an http(s)
  `redirect_url`): its title, then its rich content (`body_html`; the plain `message` when there is none), then its
  button. The content is cleaned again by `SafeHtml.SanitizeEnding` (text, links, lists, `h3`/`h4` and quotes only)
  and the button must lead to an http(s) address or a path of the site (`Forms/EndingExtras.cs`). An ending that
  belongs on a page of the site (`ending.page`) is shown here too, followed by a "Continue to …" link to that page:
  this starter has no script for forms, and carrying the result to an output-cached page is not worth the risk of a
  cached response holding one. The page records
  `view` and `start` events with the CMS.
- **No published `contact` form:** a built-in name, email and message form (plus a topic list from the contact page's
  `form_topics`) is sent with the plain `FormSubmission` body.
- **Contact pages:** a `contact-page` with `form_heading`/`form_intro` shows the form in its form slot. Contact pages
  at other paths (and other locales) link to `/contact`.

The Data Protection key ring signs form state and antiforgery tokens. In containers, persist it (or accept that a
form left open across a redeploy starts again).

## Demo mode

`LOOMWORK_DEMO=true` is for public demos of sample content (the live demos on `*.loomwork.link`):

- a banner at the top of every page (`role="note"`, not dismissible) saying the business is fictitious;
- "Fictitious, for demonstration only" on content a real business would ask visitors to act on: page types and
  collections such as services, products, menus, plans, pricing, careers, events and case studies, and sections or
  items with prices, salaries or application details (`Demo/DemoNotices.cs`);
- buttons that would buy, book, sign up or apply lead to `/demo`, which explains that nothing is real (except links to
  `/shop` when the CMS has a commerce catalog: they go to the test-mode shop; see [Commerce](#commerce));
- titles end with "(Loomwork demo)", and the JSON-LD organization description calls the business fictitious;
- the contact page and `/privacy` say messages go to the Loomwork team.

On every site the footer links to Loomwork, its source code (AGPL-3.0), Brent Ferree's project page, Contact and
Privacy. Edit `Pages/Shared/_Layout.cshtml` to change them for your own site.

## Commerce

When the CMS has a commerce catalog (spec 057), the site sells: product listing and pages, a cart and checkout on
the payment provider's hosted page. There are no new environment variables: the site uses `LOOMWORK_API_URL` and
`LOOMWORK_READ_TOKEN` like everything else.

**Turning it on.** In the Loomwork Admin UI, install the "Commerce catalog" content template (it adds the `products`
and `product_categories` collections) and publish at least one active product. Then, under Settings → Commerce,
enable each payment provider (Stripe, PayPal, Shopify, Amazon Pay), choose test or live, and enter its credentials
(write-only; they stay in the CMS, never in this site). The site detects the catalog (`GET /v2/commerce/products/`
returns at least one product; cached for `Starter:CacheSeconds`, cleared by revalidation) and then shows "Shop" in
the navigation, a cart link with a badge in the header, and loads `wwwroot/js/commerce.js`. Without a catalog,
`/shop…` keeps rendering whatever CMS content lives there (a page or a collection such as `/shop/{fields.slug}`).

| Route | What it is |
|---|---|
| `/shop` | listing, `?category=` (from `product_categories` or the products' categories) and `?page=` |
| `/shop/{slug}` | product: gallery, variant picker (options → variant, price, compare-at price, availability), quantity, add to cart, related products, `Product` JSON-LD with one `Offer` per variant |
| `/shop/cart` | the cart (noindex) |
| `/shop/thanks` | order status after checkout (noindex) |
| `POST /api/commerce/quote` | `{ lines }` → the CMS quote (prices always come from the CMS) |
| `POST /api/commerce/checkout` | `{ provider, lines, email?, locale? }` → checkout session; return URLs are `SITE_URL/shop/thanks?order={ORDER_ID}&token={TOKEN}` and `SITE_URL/shop/cart` |
| `POST /api/commerce/paypal-capture` | `{ order_id, token }` → captures an approved PayPal order |
| `GET /api/commerce/order-status` | `?order=&token=` → `{ status, test_mode }` (no personal data) |

`cart` and `thanks` are reserved product slugs. The `/api/commerce/*` routes call `/v2/commerce/*` with the read key
on the server, validate input (1 to 50 lines, quantities 1 to 99), forward the visitor's address and user agent for
the API's rate limits, refuse cross-site posts and map errors to messages a visitor understands: 409 `QUOTE_CHANGED`
(the cart re-quotes and shows the problems), 422 `PROVIDER_NOT_ENABLED`, 502 `PROVIDER_ERROR` (the provider's message),
429. Code: `Commerce/` (`Catalog.cs` types, money and the variant picker; `ShopRules.cs`; `CommerceApi.cs`;
`CommerceEndpoints.cs`; `CommerceHtml.cs`) and the shop branch of `Pages/Site.cshtml.cs`.

**Cart storage.** The cart is kept in the browser's `localStorage` (`loomwork_cart`: SKUs and quantities only),
driven by `wwwroot/js/commerce.js`, not in a cookie. That keeps every page cacheable (no per-visitor HTML, so output
caching still works), needs no antiforgery token or server session, sends nothing on ordinary requests, and matches
the other starters. It is strictly functional, and `/privacy` says so when commerce is on. Every change re-quotes the
cart through `/api/commerce/quote`; the browser never decides a price.

**Checkout.** One button per provider the CMS enables (from the quote). Stripe and Shopify redirect to their hosted
checkout (only https URLs, or localhost, are followed). PayPal loads its JS SDK with the returned `client_id`, renders
its buttons for `paypal_order_id` and captures through `/api/commerce/paypal-capture`. Amazon Pay loads `checkout.js`
and renders its button from the signed payload. Provider scripts load only after the visitor picks that provider. The
thanks page polls the order status until it is paid, failed or canceled (or 90 seconds pass); when paid it empties the
cart and tracks `purchase`.

**Test mode and demos.** When the quote says `test_mode: true`, the cart shows the providers' test instructions
(Stripe test card 4242 4242 4242 4242, PayPal and Amazon Pay sandbox buyer accounts, Shopify development store test
payments). With `LOOMWORK_DEMO=true` it also shows "Demo store: nothing here is real or for sale…", and if the CMS
is *not* in test mode no checkout buttons are rendered and `/api/commerce/checkout` re-quotes and refuses with 403
`LIVE_MODE_IN_DEMO`, so a demo can never take a real payment.

**Content-Security-Policy.** The server learns which providers an environment enables from a one-line quote of the
first product, cached with the catalog check. Only the `/shop/cart` response adds their sources (PayPal:
`https://www.paypal.com https://www.sandbox.paypal.com` in script, frame and connect, `https://www.paypalobjects.com`
in script and img; Amazon Pay: the three `static-*.payments-amazon.com` hosts in script, connect and img). Stripe and
Shopify are redirects and need none. Every other page keeps the strict policy.

**Analytics.** `commerce.js` tracks `view_item`, `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout`
and `purchase`; `analytics.js` maps them to GA4 ecommerce events (value and prices in major units, `items` with
`item_id`, `item_name`, `item_variant`, `price`, `quantity`), `{ event, ecommerce }` for Google Tag Manager, PostHog's
"Product Viewed", "Product Added", "Product Removed", "Cart Viewed", "Checkout Started" and "Order Completed", and
Plausible events with flat props (revenue on purchases).

## Analytics

Each provider loads only when its setting is present; with none set, no analytics code is sent at all.

| Provider | Settings | Cookies | Consent |
|---|---|---|---|
| PostHog | `POSTHOG_KEY`, `POSTHOG_HOST` | none (`cookieless_mode: 'always'`, `person_profiles: 'identified_only'`) | not needed |
| Plausible | `PLAUSIBLE_DOMAIN`, `PLAUSIBLE_SRC` | none | not needed |
| Google Analytics 4 | `GA4_MEASUREMENT_ID` | `_ga…` | required |
| Google Tag Manager | `GTM_CONTAINER_ID` | depends on your tags | required |

PostHog runs in its cookieless mode: nothing is stored in the browser, and PostHog counts unique visitors and
sessions on its servers from a hash of the IP address and user agent with a salt that changes every day. The PostHog project must have Settings → Web analytics → Cookieless tracking turned on, or PostHog drops the events.

```bash
# PostHog only (what the live demos run)
POSTHOG_KEY=phc_… POSTHOG_HOST=https://us.i.posthog.com LOOMWORK_SITE_ID=agency
# Plausible, self-hosted
PLAUSIBLE_DOMAIN=example.com PLAUSIBLE_SRC=https://stats.example.com/js/script.js
# Google Analytics 4, or Tag Manager (or both)
GA4_MEASUREMENT_ID=G-XXXXXXXXXX
GTM_CONTAINER_ID=GTM-XXXXXXX
```

- **How it loads:** `Pages/Shared/_Analytics.cshtml` writes the enabled providers' public settings into a JSON block
  and loads `wwwroot/js/analytics.js`. There are no inline scripts.
- **Consent:** when GA4 or GTM is on, a cookie banner appears (accept or reject; it works without JavaScript by
  posting to `/consent`, and is enhanced by script). The choice is kept for 180 days in a first-party
  `loomwork_consent` cookie; "Cookie settings" in the footer reopens it. Google Consent Mode v2 defaults every
  storage type to `denied`, and the Google scripts (and GTM's `noscript` frame) load only after acceptance.
  Rejecting later clears `_ga` cookies.
- **Events:** `window.loomworkTrack(event, props)` sends to every enabled provider, adding `site`. Forms send
  `form_view`, `form_start` and `form_submit`; the shop sends ecommerce events (see [Commerce](#commerce)).
- **Privacy:** `/privacy` describes only the providers that are on.
- **Another provider:** add a class implementing `IAnalyticsProvider` in `Analytics/AnalyticsOptions.cs` (its
  setting, client config, CSP hosts, whether it needs consent, privacy text), list it in `AnalyticsOptions.Factories`,
  and add its loader and a `track()` line to `analytics.js`. There is deliberately no "paste any script" setting.

## Security headers

Every response has a Content-Security-Policy built from configuration (`Security/ContentSecurityPolicy.cs`):
`script-src 'self'` plus the hosts of Turnstile and of each enabled analytics provider, images from `'self'`,
`data:` and any https host, `object-src 'none'`, `frame-ancestors 'self'`. The cart page alone adds the enabled
payment providers' hosts (see [Commerce](#commerce)). `frame-src` is `'self'` plus `https://<host>` for each
host in `LOOMWORK_EMBED_HOSTS` (by default the YouTube and Vimeo players), the same list the rich-text sanitizer
uses, so a player an editor embeds is neither stripped nor blocked. To embed a player from another host, add its
host name to that variable (setting it replaces the defaults, so list those you still want). Site themes add nothing: their tokens and fonts come from `/theme.css` and
`/fonts` on this site. Notification banners add nothing either: `/lw-banners.js` and `css/banners.css` are on this site; nor does the share bar (`/lw-share.js`, `css/social.css`, no inline handlers). GTM tags that inject inline scripts need their hosts added too.

## SEO

`<head>` is the item's resolved `seo` block rendered by `HeadTags.Render(seo)` in `Pages/Shared/_Layout.cshtml`:
title, description, robots, canonical, Open Graph, X card, hreflang alternates and JSON-LD. Pages the CMS has no
item for (blog index, filters, author pages, collection indexes, a generated FAQ) get a block built from the site
settings (`Cms/SeoDefaults.cs`). Nothing is hard-coded.

Redirects from **Settings → Redirects** are applied by `Cms/Redirects.cs` before routing: the list is fetched
from `/v2/seo/redirects/` and cached for 60 seconds, exact paths win over `*` wildcards, and 410 rules answer
"Gone". The middleware matches locally, so redirect hit counts in the Admin UI don't go up; switch to
`/v2/seo/redirects/?path=` lookups if you want them.

## Preview

1. Set `LOOMWORK_PREVIEW_TOKEN` (a write key) and `LOOMWORK_PREVIEW_SECRET`.
2. Open `/api/preview?secret=<secret>&path=/journal/my-draft`. The site checks the secret (in constant time), sets
   an HttpOnly cookie encrypted with ASP.NET Data Protection (it can't be forged by hand and carries no key) and
   redirects to `path` (same-site paths only).
3. While the cookie is valid, pages are read through a second `LoomworkClient` that uses the write key with
   `preview=1`, on the server only. Output caching is off for those requests, responses are `no-store`, and a
   banner links to `/api/preview/exit`.

The write key never appears in HTML, CSS or any response; the smoke tests check this. In containers, persist the
Data Protection key ring (or accept that preview cookies end when the container restarts).

## Revalidation

Pages are output-cached (5 minutes by default) and tagged: every page `nav`, plus `page:{slug}`,
`post:{slug}`, `posts` and `collection:{key}` for what it shows. robots, sitemaps, llms and RSS are tagged
`seo-files` (1 hour).

Add a webhook in **Settings → Webhooks** pointing at `https://your-site/api/revalidate` with the events
`page.all`, `post.all` and `collection_item.all`, and the same secret as `LOOMWORK_WEBHOOK_SECRET`. The endpoint
verifies `X-CMS-Signature` (HMAC-SHA256 of `{timestamp}.{raw body}`, timestamps within 5 minutes) and evicts:

| Event | Tags evicted |
|-------|--------------|
| `page.*` | `nav` (pages feed the navigation, so all HTML), `page:{slug}`, `seo-files` |
| `post.*` | `post:{slug}`, `posts`, `seo-files` |
| `collection_item.*` | `collection:{key}`, `seo-files` |
| anything else | everything |

It also clears the in-memory cache of site settings, schema, routes and collections. The output cache is in
memory per instance: with several instances, use a shared store (Redis output caching) so one webhook clears
them all.

## Members-only content

Loomwork can restrict pages, posts and collection items to visitors who hold an access tag
([guide](https://www.loomwork.link/docs/members-only-content/)). This starter renders public content and does not
sign visitors in. To add a members' area:

1. Sign visitors in your own way, and keep each visitor's id and access tags in a server-side session or a signed,
   HTTP-only cookie.
2. Put the environment's visitor signing secret (Admin UI → Settings → Visitor access) and its environment id in
   server-only settings (user secrets or environment variables: `Loomwork:VisitorSecret`, `Loomwork:VisitorAudience`).
3. In a page model, sign a token per request and read with it:

   ```csharp
   var claims = VisitorClaims.Sign(secret, audience, User.FindFirstValue(ClaimTypes.NameIdentifier)!, tags);
   Guide = await cms.WithVisitor(claims).Pages.GetOrNullAsync<Guide>("guide", slug);
   Response.Headers.CacheControl = "private, no-store";
   ```

   `WithVisitor` gives a client for one request: never register one that holds claims as a singleton, and put no `[ResponseCache]` or output caching on these pages.
4. Never prerender or cache what was read with a visitor's token, and send `Cache-Control: private, no-store` on
   those pages. Public pages can stay cached: they never hold restricted content.

Images and files stay public. Restricting a page does not restrict its media.

## Tests

```bash
pnpm starter:aspnetcore:test     # or: dotnet test starters/aspnetcore/Loomwork.Starter.slnx
```

- **Renderer tests** read five of the sample sets (`ember-and-oak`, `harbor-table`, `northlight-studio`, `relay`
  and `wayfarer-journal`, listed in `SampleSet.Names` in `tests/Loomwork.Starter.Tests/SampleSets.cs`) straight
  from `samples/<set>/content` (no build step): every page and collection item of each of those sets renders, every section appears, core components have their markup, references
  resolve, every field type is used and rendered, text is encoded, images have alt, width and height.
- **Smoke tests** start the site in memory (`WebApplicationFactory`) against a live API (the demo stack from
  `pnpm demo <set>` on :3960, or the one your `LOOMWORK_*` variables point at): home, a landing page, the blog index and page 2, a post, an author and a category,
  the FAQ, the contact page, a collection item and index, each non-default locale's home, robots, sitemaps,
  llms and RSS, `/contact` and `/privacy`. They check status, `<title>`, canonical, `og:image`, JSON-LD (parses,
  has `@type`), that no write key appears anywhere, preview and revalidation. They are skipped when no API is
  reachable.
- **Form engine tests** mirror `packages/forms/tests` case by case; **renderer and submitter tests** cover every
  field type, linked errors and the API error mapping.
- **Site feature tests** run the site in memory against a fake API: the contact fallback, a step form (validation,
  Back, hidden values, Turnstile and started tokens, events), API refusals, antiforgery, demo and privacy pages,
  consent gating and the CSP.

Screenshots: with the site on :4300, run `node ../starters/aspnetcore/scripts/screenshots.mjs` from `admin/`
(it uses the Playwright installed there); files go to `screenshots/`.

## Deploy

In this repository, build the container from the **repository root**, since the starter references
`packages/dotnet` by project (a site made with `create-loomwork-site` has its own `Dockerfile` and builds from its
own folder):

```bash
docker build -f starters/aspnetcore/Dockerfile -t loomwork-site .
docker run -p 8080:8080 --env-file starters/aspnetcore/.env loomwork-site
# .NET 8: --build-arg DOTNET_VERSION=8.0 --build-arg TARGET_FRAMEWORK=net8.0
```

- **Azure App Service** (Linux; pick a runtime stack that matches the target framework you publish): `dotnet publish src/Loomwork.Starter -c Release -f net8.0` and
  deploy the folder (zip deploy, GitHub Actions or `az webapp deploy`), or deploy the container. Set the variables
  as application settings and the health check path to `/healthz`.
- **Railway / Render / similar**: build with the Dockerfile above (repository root as context). The container
  listens on `$PORT` when it's set and trusts the platform proxy's `X-Forwarded-*` headers
  (`ASPNETCORE_FORWARDEDHEADERS_ENABLED=true`). Health check: `/healthz`.
- **Azure Container Apps / any container host**: use the image above; the container listens on 8080 (or `$PORT`). Put the
  write key and secrets in the host's secret store, not in the image.
- **Behind a proxy**: the site generates absolute URLs from the CMS base URL or `SITE_URL`, not from request
  headers. `Program.cs` already calls `UseForwardedHeaders` for `X-Forwarded-For` and `X-Forwarded-Proto`, trusting
  `LOOMWORK_TRUSTED_PROXY_HOPS` proxies (default 1), so HTTPS is detected behind a TLS-terminating proxy (the
  preview and consent cookies get their `Secure` flag) and the visitor's address is the real one. Set the variable
  to the number of proxies in front of the site when there is more than one.

Nothing in this starter needs Node at build or run time.

**The .NET client.** [`Loomwork.Client`](https://www.nuget.org/packages/Loomwork.Client) is on NuGet (0.1.0).
Inside this repository the starter uses the client's source through a `ProjectReference` to
`packages/dotnet/src/Loomwork.Client`, so the two change together. A site made with `npx create-loomwork-site`
gets a `PackageReference` to the NuGet package instead; if you copy this folder out by hand, make the same swap in
`src/Loomwork.Starter/Loomwork.Starter.csproj`.

MIT licensed ([LICENSE](../LICENSE)); the Loomwork server it reads from is AGPL-3.0 (see
[LICENSING.md](../../LICENSING.md)).

## Deploy on Railway

[`railway.json`](railway.json) is the service's config as code: it builds this starter's `Dockerfile`, checks
`/healthz` before switching traffic and restarts on failure. In this repository set the service's config file
path to `/starters/aspnetcore/railway.json` and leave the root directory empty (the Dockerfile builds from the
repository root); in a project made with `create-loomwork-site`, `railway.json` sits at the root and builds the
project's own `Dockerfile`. Then set these variables and generate a domain:

| Variable | Value |
|----------|-------|
| `LOOMWORK_API_URL` | your Loomwork API, e.g. `https://cms.example.com` |
| `LOOMWORK_READ_TOKEN` | an environment read key (`cms_read_…`) |
| `LOOMWORK_PREVIEW_TOKEN` | a write key, server-side only, for draft preview (optional) |
| `LOOMWORK_PREVIEW_SECRET` | `${{ secret(32) }}` in the template |
| `LOOMWORK_WEBHOOK_SECRET` | `${{ secret(32) }}` in the template; use the same value on the Loomwork webhook |
| `SITE_URL` | `https://${{RAILWAY_PUBLIC_DOMAIN}}` (or your custom domain) |
| `PORT` | `8080`, the port the app listens on (`ASPNETCORE_HTTP_PORTS`), so Railway routes to it |

The health check doesn't need the API; pages do, so make sure the API is reachable from Railway. Template steps and
variables for all five starters: [deploy/railway/starters.md](https://github.com/sirforce/loomwork/blob/main/deploy/railway/starters.md).

## AI-assisted development

[AGENTS.md](AGENTS.md) tells coding agents how this starter works: where content is fetched, how a URL
becomes a page, how to add a page type and its component, preview, revalidation, env vars and the tests to
run. [CLAUDE.md](CLAUDE.md) points to it, so tools that read either file find it.

Connect the Loomwork MCP server (`@loomwork-cms/mcp`, MIT) so the agent can work with your content too:

```bash
# Claude Code
# Local: http://localhost:3800 is the product stack (docker compose up); use http://localhost:3960 for the demo stack (pnpm demo)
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
