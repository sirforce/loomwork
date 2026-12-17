# Loomwork marketing videos

Short screen recordings of the Admin UI and the showcase sites, made from the **local** showcase with the scripts
in [`scripts/`](scripts/README.md) (re-run with `pnpm marketing:videos`). Silent, with burned-in captions and a
matching `captions.srt`; every video opens on a title card and ends on "Loomwork · Open-source headless CMS ·
loomwork.link".

Each folder has the same files:

| File | Size | Use |
|---|---|---|
| `<topic>-16x9.mp4` | 1920×1080 | Website, YouTube, LinkedIn, X, the project page |
| `<topic>-1x1.mp4` | 1080×1080 | LinkedIn and X feeds, Instagram feed (recording centred, caption below) |
| `<topic>-9x16.mp4` | 1080×1920 | Reels, Shorts, TikTok, Stories (a 1280×1080 window that follows the cursor) |
| `poster.jpg` | 1920×1080 | `<video poster>` and link previews |
| `captions.srt` | | Captions file for players and platforms that take one (YouTube, LinkedIn); the 16:9 file also has them burned in |

All are H.264 High, 30 fps, `+faststart`, with a silent AAC track (some platforms reject video without audio),
title and comment metadata set, each well under 25 MB.

## The videos

<!-- durations: from `.work/last-run.json` of the run that produced the files -->

| # | Video | Length | What it shows (beyond what browsing the sites shows) |
|---|---|---|---|
| 01 | [Change a page, see the site update](01-edit-page/) | 0:45 | Ember & Oak's wholesale landing page: typed fields from the page type, autosave, the SEO tab's search/share preview and checklist, Save, then the Next.js site refreshed by a webhook, no rebuild. |
| 02 | [Write, illustrate, publish, share](02-blogging/) | 1:06 | A post in the rich-text editor (bold, a new opening note), swapping the featured image and its alt text, Save; on the site: the note, share bar (plain links, Copy link), previous/next posts and the image lightbox. |
| 03 | [Forms with logic, and a pipeline behind them](03-forms/) | 1:27 | Harbor Table's catering form: drag a field in and undo, steps and a calculated estimate, preview; the pipeline (branch at 40 guests, tag, assign, notify); a real submission on the Nuxt site with the live estimate and the large-party ending; the entry in the inbox, scored, tagged and assigned, given a status and disposition. |
| 04 | [A catalog, a cart and hosted checkout](04-shopping/) | 1:05 | A product in the catalog (fields, image alt text, variants with SKU, price in minor units and stock), the commerce settings (hosted checkout, test-only server, write-only credentials), then on the site: variant picker, add to cart, header badge, cart quantities and subtotal, and the demo-store notice. |
| 05 | [Theme, banners and social, without a developer](05-site-settings/) | 1:18 | Theme presets with a live preview in light and dark, a failing contrast pair fixed with one click; the holiday banner (live status, tone, schedule) and dismissing it on the site; social profiles, share-button settings and the footer links. Nothing saved. |
| 06 | [A media library that feeds every site](06-media/) | 0:41 | An upload to Wayfarer Journal's library and its details, then a destination gallery on the Astro site and the lightbox (caption, "2 of 4", keyboard). |
| 07 | [Audit, roles, backups and a safe demo login](07-trust-operations/) | 0:56 | The audit log and one entry (field names, never values), roles per environment, backups and export, the sample gallery with a dry run, and the public read-only demo login with masked personal data. |
| 08 | [One CMS behind seven very different sites](08-overview-reel/) | 1:32 | The overview reel: 16 moments from 01–07, one caption each, ending on the Loomwork end card. |

## On the website

www.loomwork.link serves the videos as CMS media (Loomwork showing its own video support), not from this folder:
the web cuts live in the `loomwork-site` sample set as `samples/loomwork-site/media/video-<topic>.mp4` and
`video-<topic>-poster.jpg` (16:9 only, 1280×720 H.264 without an audio track, `+faststart`, each under 4 MB), made
from the 16:9 files here by `pnpm marketing:web-cuts` (then `pnpm media:metadata loomwork-site`). Their titles,
captions, lengths and transcripts (from `captions.srt`) are items of the `videos` collection
(`samples/loomwork-site/content/items/videos.json`); the home page shows 08, each feature on `/features/` its own
video, and `/tour/` all eight. After re-recording, re-run the web cuts and ship them with
`pnpm showcase:provision --merge --only loomwork-site` (see `deploy/railway/loomwork-link.md`). The files here stay
out of the public repository (`scripts/public-exclude.txt`); the web cuts in the sample set are public.

## Suggested post copy

Draft copy, in the voice of `../messaging.md`. Swap `[[LINK]]` for the public repo or site link before posting.

**08 · Overview reel** (X, LinkedIn, Product Hunt gallery, top of the loomwork.link home page)
> Seven demo sites, one open-source CMS behind them: pages, posts, forms with a processing pipeline, a catalog
> and cart, theming, media and an audit trail. Self-hosted, AGPL-3.0 server, MIT clients and starters.
> See it running: [[LINK]]

**01 · Edit a page** (X, LinkedIn; the "Content" section of the website)
> Edit a page, press Save, and the site updates itself: a webhook revalidates just that page on the Next.js
> starter. No rebuild, no deploy. [[LINK]]

**02 · Blogging** (X, LinkedIn, dev.to article)
> Posts with authors, categories and tags, a rich-text editor, featured images with alt text. On the site: a share
> bar with plain links (no social-network scripts), previous/next and an accessible lightbox. [[LINK]]

**03 · Forms** (LinkedIn, X thread, r/selfhosted; the forms page of the website)
> Forms aren't just fields. This one has steps, a live estimate and an ending that changes with party size, and
> every entry runs a pipeline: branch, tag, assign with a deadline, notify. Then it lands in an inbox with a
> status and a disposition. All in the same open-source CMS. [[LINK]]

**04 · Shopping** (X, LinkedIn; the commerce page of the website)
> Products are content: variants with SKUs, prices and stock, edited like any other collection. Checkout happens
> on the payment provider's hosted page, so card data never touches your server. [[LINK]]

**05 · Site settings** (X, LinkedIn, Instagram/Reels with the 9:16 cut)
> Theme a site without touching code: presets, a live preview, and every text colour checked against WCAG AA,
> with a one-click fix. Plus scheduled banners and social links. [[LINK]]

**06 · Media** (X; the media/SEO section of the website)
> One media library for every site you run, on your own storage (local disk, Azure Blob or S3-compatible), with
> galleries and a lightbox in every starter. [[LINK]]

**07 · Trust and operations** (LinkedIn, Hacker News comment, the security/ops section of the docs)
> Who changed what, where and when, without ever logging the values. Roles per environment. Backups, exports and
> sample sites in one package format, with a dry run first. And a public demo login that's read-only with
> personal data masked, enforced on the server. [[LINK]]

## Where to use them

| Place | Video |
|---|---|
| loomwork.link home page, "See it in action" | 08 (web cut, click to play, poster) |
| loomwork.link `/features/` and `/tour/` (all eight) | 01 Admin UI, 02 content modeling, 03 forms, 04 commerce, 05 SEO and sharing, 06 media, 07 operations |
| brentferree.com project page | 08, with 03 and 07 as the "details you don't see by browsing" examples |
| X / LinkedIn launch thread | 08 first, then one feature video per post (1:1 cut in feeds) |
| Reels / Shorts / TikTok | 9:16 cuts of 05, 03 and 08 |
| Product Hunt gallery | 08 (16:9) plus stills from the posters |
| Docs | 03 in the forms guide, 07 in the operations guide |

## Notes and honesty

- Recorded against the local showcase (fictional businesses, marked as demos on every site). On-screen addresses
  show the production host names (`coffee.loomwork.link`, `cms.loomwork.link`, …) instead of the local tunnel
  addresses; nothing else on screen is altered. Image URLs in two Admin inputs are blurred.
- No password, API key or real personal address is shown: sign-in happens before recording, the audit entry shown
  is one made by `admin@loomwork.local`, and the form entry is a marked test ("Marketing demo",
  `marketing-demo@example.com`).
- Not shown, because this build of the showcase can't do it yet: creating a brand-new post from the Admin (02
  edits a published post instead), the credit and licence form in the media library (06), and a payment provider's
  hosted checkout page (04 stops at the demo-store notice). See `scripts/README.md`.
