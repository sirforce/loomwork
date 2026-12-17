# 061 - Notification banners

Status: implemented (December 2026)

## Goal

Editors can show a notice at the top of a site, either across the whole site or on chosen pages. Each banner has
a start and end time, and the editor decides whether visitors can dismiss it and whether it can be collapsed.
Examples: "Closed 24–26 December", "Free shipping this weekend", "Scheduled maintenance Sunday 02:00–04:00 UTC",
a product recall notice that must not be dismissible.

This is separate from the demo bar and the SAMPLE SITE pill (spec 052), which are Loomwork's own fixed chrome and
always sit above any banner.

## Content model

A new site setting, `site.banners`: an ordered list of up to 10 banners, validated by the API (`seo.schemas.ts`)
and typed in `@loomwork/client` (`SiteBanner`).

| Field | Type | Notes |
|---|---|---|
| `id` | string | Stable slug (`[a-z0-9-]{1,64}`), unique; dismissal is remembered by id |
| `message` | string | Required; plain text with inline links (limited Markdown: `**bold**`, `[text](url)`), ≤ 300 chars |
| `title` | string \| null | Optional short lead-in, shown in bold; also the collapsed label |
| `link` | `{ label, url }` \| null | Optional call to action (`/path` or `https://`) |
| `tone` | `info` \| `success` \| `warning` \| `critical` | Colour and icon; colours come from the site theme (spec 060), contrast-checked |
| `starts_at` / `ends_at` | ISO 8601 datetime \| null | Shown only within the window; either may be open-ended; `ends_at` must be after `starts_at` |
| `timezone` | IANA zone \| null | For the Admin UI's display only; times are stored in UTC |
| `scope` | `site` \| `pages` | Site-wide or only on listed paths |
| `paths` | string[] | With `scope: pages`: exact paths (`/shop`) or prefixes (`/blog/*`), ≤ 50 |
| `exclude_paths` | string[] | Site-wide banners can skip pages (e.g. `/checkout`) |
| `dismissible` | boolean | Visitors can close it; remembered per banner id (and `updated_at`, so an edited banner shows again) |
| `collapsible` | boolean | Visitors can collapse it to a slim one-line bar and expand it again; remembered the same way |
| `locales` | string[] \| null | Limit to locales; otherwise all. Localized `message`/`title`/`link` follow the site's existing locale rules |
| `updated_at` | datetime | Set by the API on save |

`dismissible` and `collapsible` may both be true (collapse first, dismiss from either state). A `critical` banner
can be neither, so it always shows in full.

## API

- Part of the site settings document (`GET/PUT /v2/seo/site/`), so it is versioned, audited (spec 056:
  `content.site_settings.updated`, with the changed field names only) and exported/backed up with the rest.
- The read endpoint returns only banners that are active **now**, plus at most the next upcoming change time as
  `banners_next_change_at`, so caches (the starters' content cache, CDN) can expire exactly when a banner starts
  or ends. Preview mode (`preview=1`, write key) returns all banners with their windows, so editors can see
  scheduled ones.
- Scheduled starts/ends need no job: activity is evaluated at read time.

## Admin UI

Settings → Banners:
- a list with status chips (Live, Scheduled, Ended, Draft = no window yet), drag to reorder;
- an editor with a live preview in the site's theme (light and dark, phone and desktop widths) and every field
  above; start/end pickers in the tenant's time zone with the UTC equivalent shown;
- path pickers that suggest the site's pages; a warning when a page-scoped banner matches no page;
- role rules as for other site settings (editors and above; read-only for viewers and the demo visitor).

## Starters and website

All five starters and the website render banners the same way (shared logic in the Next.js/Astro/website core,
the Nuxt/SvelteKit core, and a C# port):

- placement: directly under the demo bar (on demos) and above the site header; several banners stack in order;
- pure selection logic (`activeBanners(banners, { path, locale, now })`) with unit tests for windows, scope,
  prefixes, exclusions and locales;
- semantics: `role="region"` with `aria-label` per banner, `role="alert"` only for `critical`; dismiss and
  collapse are real `<button>`s with labels and `aria-expanded`; 44px targets; respects reduced motion;
- dismiss/collapse state in `localStorage` keyed by id and `updated_at`; no cookies, so no consent needed;
  server-rendered visible by default and hidden before paint by a tiny inline-free script (CSP-safe in ASP.NET Core:
  external script plus a `data-` attribute check) to avoid flashes;
- works without JavaScript (banner simply shows; buttons hidden);
- themed through `--lw-*` tokens with tone colours nudged to AA contrast;
- responsive: wraps to two lines on phones, the collapsed bar is one line with the title or the first words.

## Samples

Add one banner to three demos to show the range: Ember & Oak (site-wide, dismissible holiday shipping notice),
Harbor Table (page-scoped to `/reservations`, collapsible, "Closed Mondays"), Relay (`warning`, scheduled
maintenance window, neither dismissible nor collapsible). Pack tests validate banners like other site settings.

## Tests and checks

API schema and read-time filtering (unit + DB), Admin form and preview (component tests), starter logic and
render tests per starter, the website site test, and new checks in `e2e/showcase` (banner visible on the right
pages, dismiss persists across navigation, collapse toggles, not shown outside its window) and the responsive audit.
