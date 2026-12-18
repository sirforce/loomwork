# AGENTS.md: website (www.loomwork.link)

The marketing site and developer guide: Astro on the Node adapter (server output). See `README.md` for commands,
the content model and the file map.

- **Marketing content is in Loomwork.** Home, features, demos, starters, pricing, community, roadmap themes,
  samples intro, contact, quick starts and the blog are content in the Loomwork tenant (sources:
  `samples/loomwork-site`), read through `src/lib/cms/` with the read key. Don't hard-code what editors own; add
  fields or section types to the sample set's `schema.json` and render them in `src/components/Section.astro`.
- **Docs stay Markdown.** The developer guide is `src/content/docs/*.md` (frontmatter `title`, `description` up to
  170 characters, optional `nav` and `updated`), ordered by `DOCS_SIDEBAR` in `src/lib/site.ts`. It also feeds
  `llms.txt`, `llms-full.txt` and the `loomwork://guide/{page}` resources of `@loomwork-cms/mcp`
  (`pnpm --filter @loomwork-cms/mcp guide:bundle` after changing docs). Never move docs into the CMS.
- **Rendering.** Pages render on request unless they `export const prerender = true` (docs, changelog, robots.txt,
  llms-full.txt and their share images). Load all CMS data in the page's frontmatter, through the cache: a
  `CmsUnavailableError` there becomes the 503 page.
- **Shared core.** `src/lib/loomwork/` is a copy of the starters' core (`starters/astro/src/lib/loomwork`); a test
  keeps them identical. Change it in the starters, then copy.
- **Lightbox.** `mountLightbox()` (shared core `src/lib/loomwork/lightbox.ts`) runs once from `Base.astro`. A link
  `<a href="<full image>" data-lightbox>` around an image opens it in the viewer (without JavaScript the link opens
  the image); `data-lightbox="auto"` only when the image is meaningfully larger than shown. CMS pictures opt in with
  `<Picture pic lightbox caption group />` (`src/lib/lightbox-site.ts`): generated graphics link to their SVG
  original, and themed pictures carry both variants (`data-lightbox-light`/`-dark`) so the link follows the theme.
  Enlarged: diagrams (anywhere, even as a hero), feature illustrations, how-it-works steps, illustrated sections,
  galleries, demo screenshots on /demos/ and quick starts. Not: logos, framework logos, hero art, icons.
  `data-no-lightbox` on an image or any ancestor opts out. `data-lightbox-scope` on a container wraps its images
  with alt text in the browser (the docs `.prose` and blog bodies, so Markdown images enlarge). Previous/Next browse
  the links in the closest `[data-lightbox-group]` container (else the `article`, else `main`), or every link with
  the same `data-lightbox-group="name"`. Caption: the image's own `figcaption`, else `data-lightbox-caption`, else
  the alt text.
- **Site theme (spec 060).** `Base.astro` reads `settings.site.theme` (`getSiteSettings()`, cached) through
  `src/lib/site-theme.ts`; with none, or the CMS unreachable, the Loomwork brand theme (`BRAND_THEME`, equal to
  the loomwork-site sample's, a test checks). The head gets the theme stylesheet (`themeCss`, keyed on
  `data-theme`, the light/dark toggle's attribute), font preloads from `/fonts` (copied by `scripts/fonts.mjs`; no
  `@fontsource` CSS imports), theme-color and `/manifest.webmanifest`; `<html>` gets the variant attributes; the
  toggle's first value follows the theme mode. `src/styles/theme.css` maps global.css onto the `--lw-*` tokens and
  holds the header/hero/cards/buttons/density variants (CSS only; markup unchanged). Brand primitives in global.css
  are `--brand-*` (the logo mark keeps them). Prerendered pages (docs, changelog) take the theme at build time.
- **Notification banners (spec 061).** `Base.astro` renders `activeBanners(site.banners, { path })` from the shared
  core above the header and loads `/lw-banners.js` (`src/pages/lw-banners.js.ts`) when the site has banners; the
  cached site settings expire at `banners_next_change_at`. Guide: `src/content/docs/banners.md`.
- **Social links and sharing (spec 062).** `Base.astro` passes `socialLinks(site.social)` from the CMS site
  settings to `Footer.astro` (under the tagline); www's list is empty until the owner adds real profiles, so nothing
  renders. Blog posts render `ShareBar.astro` after the body for the canonical URL (`shareView`, sharing options from
  the settings, defaults without the CMS), which loads `/lw-share.js` (`src/pages/lw-share.js.ts`) with `defer` only
  there. Posts pass `author`, `section` (first category) and `tags` to `Base` for `article:*` tags; docs are
  `article:section` "Developer guide". Every page has its own title, description, canonical `og:url` and share image
  (`ogImagePath`); `tests/site.test.mjs` checks the full tag set for docs, the changelog and posts. The changelog is
  one page, so it has no share bar.
- **Conversion events.** Links to quick starts, demos, GitHub, samples and the CMS demo go through `Button.astro`
  or `trackAttrs()` so they are tracked.
- **Secrets.** `LOOMWORK_READ_TOKEN` and `LOOMWORK_WEBHOOK_SECRET` stay on the server (`astro:env/server`). The
  visitor password is public on purpose but only comes from `SHOWCASE_VISITOR_PASSWORD_PUBLIC`; never hard-code it.
- **Writing.** Plain and practical; only claim what the code does; mark unfinished features "In development".
  Never name other CMS or form products (the tests check).
- **Checks.** `pnpm website:build && pnpm website:test` (unit tests, then the built server against the fixture CMS
  on ports 4403–4405: SEO, links, sitemap, llms files, caching, revalidation, fallbacks, forms, samples).
