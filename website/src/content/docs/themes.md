---
title: Site themes
nav: Themes
description: Choose colours, fonts and layout variants for your site in the Admin UI, read them from the API, and apply them in any starter as CSS custom properties.
updated: 2026-12-17
---

A **site theme** is the look of the sites that read an environment: light and dark colours, a heading and a body
font, corner radius, and variants for the header, hero, cards, buttons and spacing. Editors change it in the Admin UI;
every starter turns it into CSS custom properties and attributes on `<html>`, so the site changes without a deploy.

The site theme is not the Admin UI's **branding** (Settings → Branding: logo, favicon and colours of the Admin UI
itself for a tenant). Branding never reaches your sites.

## Change the theme in the Admin UI

Open **Settings → Theme** (Admins and Owners; others see it read-only). Each environment has its own theme, so you
can try a change in Development or Staging first.

- **Presets:** start from one of the sample sites' themes (Warm & earthy, Editorial, Fine dining, Bright product,
  Bold minimal, Nightlife, Product launch), or **Reset to starter defaults**.
- **Mode:** `light`, `dark`, or `auto` (follows the visitor's system setting; the site's light/dark toggle can
  override it).
- **Palettes:** a light and a dark palette, each with `background`, `surface`, `text`, `muted`, `primary`, `accent`,
  `border` and `on_primary` (text on primary buttons).
- **Fonts:** a heading and a body font from a curated list of open-licence fonts (Inter, DM Sans, IBM Plex Sans, Space
  Grotesk, Sora, Archivo, Syne, Fraunces, Playfair Display, Source Serif 4, Cormorant Garamond, DM Serif Display,
  Bebas Neue, Anton, Oswald, JetBrains Mono). Sites self-host them; no font service is called.
- **Variants:** `radius` (none, subtle, soft, round), `header` (inline, centered, masthead, minimal), `hero` (split,
  full-bleed, editorial, statement), `cards` (flat, bordered, elevated, overlay), `buttons` (square, rounded, pill,
  outline) and `density` (compact, comfortable, spacious).
- **Preview** shows the result as you edit.

The editor checks contrast as you go (WCAG AA, 4.5:1) for text on the background, text on surfaces, button text on
the primary colour, and muted text on the background, and offers a one-click fix. The warnings don't block saving,
but the starters apply the same check: a failing colour is nudged until it passes, and the change is logged in
development.

Theme changes are recorded in the [audit log](/docs/audit-log/) (`seo.site.updated`).

## Read the theme from the API

The theme is the `theme` object of the environment's site settings (shortened here; this is the Ember & Oak sample):

```bash
curl -H "Authorization: Bearer $LOOMWORK_READ_TOKEN" "$LOOMWORK_API_URL/v2/seo/site/"
```

```json
{
  "data": {
    "name": "Ember & Oak",
    "theme": {
      "mode": "light",
      "colors": { "background": "#F6EFE6", "surface": "#FFFDF9", "text": "#2B1A12", "muted": "#6B5A4E",
                  "primary": "#B8501C", "on_primary": "#FFFFFF", "accent": "#5E7B5A", "border": "#E4D8CA" },
      "dark": { "background": "#1A120D", "surface": "#241912", "text": "#F6EFE6", "muted": "#C2B2A4",
                "primary": "#E07A45", "on_primary": "#1A120D", "accent": "#9DB896", "border": "#3A2A20" },
      "fonts": { "heading": "fraunces", "body": "inter" },
      "radius": "soft", "header": "centered", "hero": "split", "cards": "elevated", "buttons": "rounded", "density": "comfortable"
    }
  }
}
```

Every key is optional, and `theme` may be `null` (no theme: the site keeps its own stylesheet). Colours are `#RRGGBB`.
With the TypeScript client: `const { theme } = await loomwork.seo.site();`.

To change it from code, `PUT /v2/admin/seo/site/` with a write key (Owner or Admin). The body replaces the whole site
settings object, so read it first and change only `theme`.

There is no theme webhook event: sites pick up a new theme when their cached copy of the site settings expires.

## Apply it in a starter

The JavaScript starters share one module, `theme.ts` (in `src/lib/loomwork/`, or `shared/loomwork/` in Nuxt):

| Function | Returns |
|---|---|
| `resolveTheme(theme)` | A complete theme with defaults filled in and contrast fixed, or `null` |
| `themeCss(resolved)` | The stylesheet: custom properties for light and dark |
| `themeAttributes(resolved)` | Attributes for `<html>` |
| `themePreloads(resolved)` | `<link rel="preload">` entries for the fonts in use |
| `themeColors(resolved)`, `themeManifest(resolved)` | `theme-color` values and the web app manifest colours |

The ASP.NET Core starter has the same logic in `Theming/SiteTheme.cs` and serves it as `/theme.css` (cached and
versioned), so a strict Content Security Policy needs no inline styles for it.

`<html>` gets `data-lw-theme`, `data-theme-mode`, `data-theme-header`, `data-theme-hero`, `data-theme-cards`,
`data-theme-buttons`, `data-theme-radius` and `data-theme-density`. Style your own components with the custom
properties:

| Group | Properties |
|---|---|
| Colours (per scheme) | `--lw-bg`, `--lw-surface`, `--lw-surface-2`, `--lw-text`, `--lw-muted`, `--lw-primary`, `--lw-on-primary`, `--lw-primary-hover`, `--lw-primary-soft`, `--lw-link`, `--lw-accent`, `--lw-on-accent`, `--lw-border`, `--lw-focus`, `--lw-danger` |
| Banners | `--lw-banner-{info,success,warning,critical}-{bg,fg,accent}` (see [Banners](/docs/banners/)) |
| Shape and rhythm | `--lw-radius-sm`, `--lw-radius`, `--lw-radius-lg`, `--lw-radius-button`, `--lw-density`, `--lw-space` |
| Type | `--lw-font-heading`, `--lw-font-body`, `--lw-heading-weight`, `--lw-heading-tracking` |
| Always-dark sections | `--lw-ink`, `--lw-ink-2`, `--lw-ink-border`, `--lw-paper`, `--lw-paper-muted`, `--lw-glow`, `--lw-on-glow`, `--lw-glow-link` |

The scheme is switched with a `data-scheme="light|dark"` attribute (configurable); `auto` uses
`prefers-color-scheme`. Fonts are copied from open-source font packages into `/fonts` at build time, and only the
families in use are loaded.

If the API can't be reached, `resolveTheme` gets nothing and the starter's own stylesheet applies, so a site never
breaks because of its theme.

## Backups

The theme is part of the site settings, which travel in full exports and in backups (not in exports limited to
selected items). On import, the package's site settings win.
