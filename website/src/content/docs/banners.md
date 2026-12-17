---
title: Notification banners
description: Show a scheduled notice across the whole site or on chosen pages, dismissible or collapsible, from the site settings.
updated: 2026-12-17
---

A banner is a short notice at the top of a site: "Closed 24–26 December", "Free shipping this weekend", "Scheduled maintenance Sunday 02:00–04:00 UTC". Editors manage them in the Admin UI under **Settings → Banners**. They are part of the site settings, so they are versioned with them, recorded in the audit log and included in exports and backups.

## The setting

`site.banners` is an ordered list of up to 10 banners:

| Field | Notes |
|---|---|
| `id` | Stable slug (`[a-z0-9-]{1,64}`), unique. Visitors' dismissals are remembered by it. |
| `message` | Required, up to 300 characters. Plain text with `**bold**` and `[text](url)` links. |
| `title` | Optional short lead-in, shown in bold; also the label of a collapsed banner. |
| `link` | Optional call to action: `{ "label": "Shop", "url": "/shop" }`. |
| `tone` | `info`, `success`, `warning` or `critical`: colour and icon, from the site theme. |
| `starts_at`, `ends_at` | ISO 8601, stored in UTC. Either may be empty (open-ended). |
| `timezone` | IANA zone the editor works in; display only. |
| `scope` | `site` (every page) or `pages` (only `paths`). |
| `paths`, `exclude_paths` | Exact paths (`/shop`) or prefixes (`/blog/*`), up to 50 each. |
| `dismissible`, `collapsible` | Whether visitors may close the banner or fold it into a one-line bar. |
| `locales` | Only in these locales; empty means all. `translations` holds per-locale `message`, `title` and `link`. |
| `updated_at` | Set by the API when a banner changes; an edited banner shows again to visitors who dismissed it. |

Links must be site paths or `https://` URLs; the API rejects anything else.

## Reading banners

`GET /v2/seo/site/` returns only the banners active **now**, and `banners_next_change_at`, the next time one starts or ends. No job runs at those times: the API decides at read time. Use the timestamp to expire your cache exactly then:

```ts
const site = await cms.seo.site();
const ttl = site.banners_next_change_at
  ? Math.min(300_000, Date.parse(site.banners_next_change_at) - Date.now())
  : 300_000;
```

With a write key and `preview=1`, every banner comes back with its window, so a preview can show scheduled ones.

## In the starters

All five starters and this website render banners the same way:

- directly under the demo bar (on demo sites) and above the header; several banners stack in order;
- `activeBanners(banners, { path, locale, now })` in the shared core picks the page's banners (window, scope, prefixes, exclusions, locale);
- each banner is a `role="region"` with a label; only `critical` ones are announced with `role="alert"`; dismiss and collapse are real buttons with labels, 44 px targets and `aria-expanded`;
- visitors' choices live in `localStorage` under the banner's id and `updated_at`. No cookies, so no consent is needed;
- `/lw-banners.js`, a small external script in the page head, applies those choices before the page is painted (no flash) and works with strict Content Security Policies;
- without JavaScript the banner simply shows, without buttons;
- colours come from the theme's `--lw-banner-*` tokens, adjusted to WCAG AA contrast in light and dark schemes.

The starters' content caches keep site settings no longer than `banners_next_change_at`. A statically built site shows the banners that were active at build time, so rebuild at the start and end times (for example from a scheduled job).
