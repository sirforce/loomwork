---
title: Social links and sharing
description: List the site's social media profiles once, show share buttons on posts and other pages, and give every shared link a complete preview.
updated: 2026-12-17
---

Editors set the site's social media profiles once, in the Admin UI under **Settings → Social**. They show in the footer of every starter (and wherever an editor places a social links section) and become the Organization's `sameAs` in the structured data. The same screen chooses the share buttons: which networks, and on which kinds of page. Both are part of the site settings, so they are versioned with them, recorded in the audit log (field names only) and included in exports and backups.

## The settings

`site.social` is an ordered list of up to 12 profiles:

| Field | Notes |
|---|---|
| `network` | `instagram`, `facebook`, `x`, `threads`, `bluesky`, `mastodon`, `linkedin`, `youtube`, `tiktok`, `pinterest`, `github`, `spotify`, `soundcloud`, `mixcloud`, `twitch`, `discord`, `whatsapp`, `email`, `rss` or `other` |
| `url` | An `https://` URL (`mailto:` for email). Where a network has an obvious host the API checks it, so an Instagram profile must be on instagram.com. Reserved example hosts (`*.example`, `example.com`) are always accepted, for documentation and samples. |
| `label` | Optional; defaults to the network's name ("Instagram") |
| `handle` | Optional display handle (`@halcyonhart`) |

When `organization.same_as` is empty, the API derives it from the profiles (all but `email` and `rss`).

`site.sharing` chooses the share buttons:

| Field | Default | Notes |
|---|---|---|
| `networks` | `x`, `linkedin`, `facebook`, `bluesky`, `email` | In order. Also available: `threads`, `whatsapp`, `reddit`. "Copy link" and the device's share sheet are always added. |
| `enabled_on` | `posts` | Add `pages`, `items` (collection items with their own page) and `products`. |
| `via` | none | An X handle added to the X share text. |

`GET /v2/seo/site/` returns both, with the sharing defaults filled in.

## In the starters

All five starters and this website render them the same way, from one shared core (`social.ts`; a C# port in the ASP.NET Core starter):

- **Footer:** an icon-and-label list in a `<nav aria-label="Social media">`, with `rel="me noopener"` on each profile and 44 px targets. Nothing renders when the list is empty.
- **`social_links` section:** a heading, an intro and a list of links. With no links of its own it shows the site's profiles.
- **Share bar:** after the article body on the kinds in `enabled_on`. The share links are built on the server (no scripts or tracking from the networks) and open in a new tab. "Copy link" (it says "Link copied") and the device's share sheet appear only where the browser supports them; without JavaScript the links still work.
- **Canonical URL:** the bar always shares the page's canonical URL, never the address it was opened on, so previews and tunnels are never shared.
- **Analytics:** a click sends a `share` event with the network through the site's analytics adapter, under its consent rules.
- `/lw-share.js` is an external script, so strict Content Security Policies need no change.
- Icons are monochrome inline SVGs in `currentColor`, bundled with each starter (brand marks from Simple Icons, CC0; the rest drawn for Loomwork). Colours follow the theme's `--lw-*` tokens.

## Link previews

Every shareable page resolves a complete Open Graph and X card set in its `seo` block (`meta_tags`), which the starters render as they are:

| Kind | Tags |
|---|---|
| Posts | `og:type=article`, `article:published_time`, `article:modified_time`, `article:author`, `article:section` (the first category), `article:tag` (each tag); the featured image with `og:image:alt` and `twitter:image:alt`, else the site's default image |
| Collection items | Title, summary and image from the item: the type's `image_field`, else a hero, featured or first gallery image; alt text from the image or its `<field>_alt` field |
| Products | `og:type=product`, `product:price:amount` and `product:price:currency` from the default variant (one marked `default`, else the first) |
| Events | The start date in the shared title and description |
| Every page | `og:url` is the canonical URL; `twitter:card` is `summary_large_image` whenever there is an image |
