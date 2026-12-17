# 062 - Social links and sharing

Status: implemented (December 2026)

## Goal

1. Editors set a site's social media profiles once. They show in the footer (and anywhere an editor places a
   social links section) and feed the Organization JSON-LD `sameAs`.
2. Visitors can share blog posts and other shareable pages: share links for the common networks, a
   copy-link button and the device's own share sheet where available. None of it uses third-party scripts or
   tracking.
3. Every shareable page type (posts, pages, collection items such as destinations, events and products, the
   website's docs and changelog) has complete Open Graph and X card tags, so shared links unfurl with the right
   title, description and image.

## What exists

- Spec 039: the API resolves `seo` for pages and posts: Open Graph, X card, canonical and JSON-LD, including
  `og:type=article` with published and modified times for posts. Starters render it in `<head>`.
- `site.organization.same_as` (JSON-LD only, not shown to visitors).
- Halcyon Hart's `social_links` showcase section (Nuxt/SvelteKit only).

## Content model

`site.social`: an ordered list of up to 12 profiles. The API validates it and the client is typed.

| Field | Notes |
|---|---|
| `network` | One of `instagram`, `facebook`, `x`, `threads`, `bluesky`, `mastodon`, `linkedin`, `youtube`, `tiktok`, `pinterest`, `github`, `spotify`, `soundcloud`, `mixcloud`, `twitch`, `discord`, `whatsapp`, `email`, `rss`, `other` |
| `url` | `https://` URL (`mailto:` for email); validated per network loosely (host check where obvious) |
| `label` | Optional; defaults to the network's name (e.g. "Instagram") |
| `handle` | Optional display handle (`@halcyonhart`) |

When `site.social` is set and `organization.same_as` is empty, `same_as` is derived from it (except `email` and
`rss`).

`site.sharing`:
- `networks`: which share targets to offer, in order. Default: `x`, `linkedin`, `facebook`, `bluesky`, `email`,
  plus copy-link and the native share sheet.
- `enabled_on`: page kinds that show share buttons. Default `posts`; editors can add `pages`, `items`
  (collection items) and `products`.
- `via`: an optional X handle for the share text.

## Starters and website

- **Footer social links:** an icon-and-label list of `site.social`. Icons are inline SVGs bundled with the starter
  (simple, monochrome, `currentColor`, from an open-licensed icon set checked with `pnpm license:audit`, or drawn
  in-house), with an accessible name per link, `rel="me noopener"`, and 44 px targets. Themed through `--lw-*`
  tokens.
- **Social links section:** a reusable section/component, `social_links`, in every starter. It renders
  `site.social` or its own list. The existing Halcyon Hart section moves onto the shared implementation.
- **Share bar on posts** (and on the kinds in `enabled_on`), after the article body:
  - "Share" with links built server-side (no third-party scripts), each with an accessible name, in a new tab:
    - X: `https://x.com/intent/post?url=…&text=…`
    - LinkedIn: `https://www.linkedin.com/sharing/share-offsite/?url=…`
    - Facebook: `https://www.facebook.com/sharer/sharer.php?u=…`
    - Bluesky: `https://bsky.app/intent/compose?text=…`
    - Email: `mailto:?subject=…&body=…`
  - "Copy link", which shows "Link copied".
  - The device's share sheet via `navigator.share`, shown only where supported.
  - With JavaScript off, the links still work; copy and native share are hidden.
  - The canonical URL is shared, never the preview or tunnel URL.
  - Optional analytics event `share` with the network, through the existing analytics adapter and its consent.
  - The ASP.NET Core CSP is unchanged: external script and no inline handlers.
- **Open Graph completeness** (API `resolve-seo` plus starter fallbacks):
  - **Posts:** `og:type=article`, `article:published_time`, `modified_time`, `author`, `section` (category) and
    `tag`s; `og:image` is the featured image at 1200×630 when available, else the site default; `twitter:card` is
    `summary_large_image` when there's an image; image alt in `og:image:alt` and `twitter:image:alt`.
  - **Collection items:** title, summary and image from the item (hero/featured/first gallery image).
  - **Products:** `og:type=product`, plus `product:price:amount` and `product:price:currency` from the default
    variant.
  - **Events:** the title and description include the date.
  - **Website docs and changelog:** each page has its own title, description and image.
  - **`og:url`:** the canonical URL.
  - A test per kind asserts the full tag set.

## Admin UI

Settings → Social: an ordered profiles list with network pickers and URL checks, and the sharing options
(networks, page kinds, via handle), with a preview of the footer links and the share bar. Changes are audited
(field names only). Read-only for viewers and the demo visitor.

## Samples

Each demo gets plausible fictional profiles. Every handle uses a reserved `.example` domain or a clearly fake
handle, never a real person's or brand's account: `https://instagram.com/` URLs point to obviously fictional
handles, or the sample uses `https://example.com/social/<network>` placeholders. Choose one approach and apply it
consistently.

- Share bars are on posts in every demo, and on Wayfarer's destinations and Volta's journal.
- www gets Loomwork's real profile links only when the owner supplies them; until then the list is empty and
  nothing renders.

## Tests and checks

API schema and derived `same_as`, Admin form tests, starter logic and render tests (links, accessible names, no
scripts from other origins, canonical URL), the Open Graph tag sets per kind, an e2e check that a post has share
links and complete OG tags, and the responsive audit.

## Implementation notes

- API: `api/src/modules/seo/social.ts` (networks, loose host checks that also accept reserved example hosts,
  sharing defaults, derived `sameAs`); the public site read fills `sharing` defaults. Share targets beyond the
  defaults: `threads`, `whatsapp`, `reddit`. Copy link and the share sheet are always offered, not configurable.
- Open Graph: posts get `article:section`/`article:tag`; collection items look for an image in hero, featured,
  image, cover, images and gallery fields, with alt from `<field>_alt`; products take the price from a variant
  marked `default`, else the first; events put the start date in the og/X title and description. Images are
  used as stored: the API has no built-in resize, so `og:image` is not cropped to 1200×630.
- Starters: `social.ts`, `social-icons.ts` and `social.css` in the shared cores (C# port in ASP.NET Core);
  icons from Simple Icons (CC0-1.0) plus line icons drawn in-house. `/lw-share.js` reports `share` through
  `window.loomwork.track` / `window.loomworkTrack` and a `lw:share` event (Nuxt and SvelteKit listen for it).
- Samples: profiles use one reserved placeholder host per network (`https://<network>.example/<handle>`,
  `mailto:hello@<site>.example`); the pack validator rejects other hosts in fictional sets. No sample sets `via`.
