# 060: Site themes: the look and feel set in the CMS

Status: in progress (December 2026)

## Goal

Visitors who look at all seven demos should come away thinking "Loomwork can look like anything", not "Loomwork
sites look alike". Each site's look is content: a `theme` in its site settings, edited in the CMS. The starters
turn it into CSS custom properties and layout variants. The same starter can then wear any identity without a
code change.

The demo bar (spec 052) always keeps Loomwork's yellow, whatever the theme.

## The setting (`settings.site.theme`)

Every key is optional, and a starter falls back to its own defaults. The API validates them (`seo.schemas.ts`).

| Key | Values | Effect |
|---|---|---|
| `mode` | `light`, `dark` or `auto` | The default colour scheme. `auto` follows the device. Visitors may still switch where the starter offers it. |
| `colors` | `background`, `surface`, `text`, `muted`, `primary`, `on_primary`, `accent`, `border` (each `#RRGGBB`) | Light-scheme palette. |
| `dark` | the same keys | Dark-scheme palette. |
| `fonts` | `heading`, `body`: one of `THEME_FONTS` | Open-source families (SIL OFL), self-hosted by the starters through `@fontsource`. No font CDN. |
| `radius` | `none`, `subtle`, `soft` or `round` | Corners on cards, inputs, images and buttons. |
| `header` | `inline` (logo left, menu right), `centered` (logo centred, menu below), `masthead` (large wordmark with rules, magazine style) or `minimal` (wordmark plus a menu button at every width) | The header layout. Every variant collapses on phones (see the responsive work). |
| `hero` | `split` (text and image side by side), `full-bleed` (image behind the text, with a scrim), `editorial` (large type over a captioned photo) or `statement` (oversized type, the image secondary) | The home and landing heroes. |
| `cards` | `flat`, `bordered`, `elevated` (shadow) or `overlay` (text over the image) | Lists and grids. |
| `buttons` | `square`, `rounded`, `pill` or `outline` | Buttons and calls to action. |
| `density` | `compact`, `comfortable` or `spacious` | The spacing scale. |

`THEME_FONTS`: inter, dm-sans, ibm-plex-sans, space-grotesk, sora, archivo, syne, fraunces, playfair-display,
source-serif-4, cormorant-garamond, dm-serif-display, bebas-neue, anton, oswald, jetbrains-mono.

## Starters (all five) and the website

- **A pure `theme.ts`** (in each shared core; the ASP.NET starter has a C# port) turns the setting into:
  - CSS custom properties for both schemes, including derived tokens (hover, focus ring, subtle surfaces) computed
    from the palette;
  - `data-theme-*` attributes on `<html>` that select the variant CSS;
  - the font faces to load. Only the two families in use are loaded: latin subset, `font-display: swap`,
    preloaded.
- **Contrast is guarded:** when a palette pair falls below WCAG AA (text on background and on surface, and
  `on_primary` on primary, each at least 4.5:1), the starter adjusts the colour toward the needed contrast and
  logs a warning in development.
- **Variants are CSS** keyed on the `data-theme-*` attributes, built on the responsive layout primitives. The
  markup stays the same.
- **Theme colours replace the starter's defaults,** both on the page and in its `theme-color` meta tag and
  manifest.
- **The website** (www) uses the same mechanism with Loomwork's brand theme, from `samples/loomwork-site`.

## Demo identities (`samples/*/content/pack.json` → `site.theme`)

| Demo | Mode | Palette | Fonts | Variants |
|---|---|---|---|---|
| Ember & Oak | light | cream, espresso, ember orange, sage | Fraunces / Inter | centered header, split hero, elevated cards, rounded buttons |
| Wayfarer Journal | light | paper, ink, deep teal, terracotta | Playfair Display / Source Serif 4 | masthead, editorial hero, flat cards, square buttons, spacious |
| Harbor Table | dark | midnight navy, brass, sea green | Cormorant Garamond / DM Sans | full-bleed hero, overlay cards, outline buttons, spacious |
| Relay | light | white, electric violet, lime | Space Grotesk / Inter | statement hero, elevated cards, pill buttons, round corners |
| Northlight Studio | light | black, white, coral | Syne / Archivo | minimal header, statement hero, bordered cards, square buttons, no radius |
| Halcyon Hart | dark | near-black, neon magenta, cyan | Bebas Neue / DM Sans | full-bleed hero, overlay cards, pill buttons |
| Volta One | light | white, graphite, Volta orange | Sora / Inter | full-bleed hero, flat cards, pill buttons, round corners |

## Admin UI

Settings → Theme:
- colour pickers (light and dark) with a live contrast check;
- font selects showing a preview in each family;
- variant pickers with small thumbnails;
- a preview panel rendering sample components with the theme.

It saves to `settings.site.theme` through the existing site settings endpoint.

## Tests

- **API:** schema validation (in place).
- **Sample tool:** the validator checks every sample's theme against the same rules, plus the contrast pairs.
- **Starters:**
  - `theme.ts` unit tests: tokens, derived colours, contrast adjustment, font selection and attributes;
  - render tests asserting the variant attributes and font links;
  - the responsive audit at phone and desktop width for every demo, with its theme applied.
- **Admin UI:** the settings form, the contrast warnings and the preview.
