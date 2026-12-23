# Loomwork website

[www.loomwork.link](https://www.loomwork.link): the marketing site and developer guide, built with
[Astro](https://astro.build) (MIT) on the Node adapter. It runs on Loomwork itself: the marketing pages and the blog
are content in a Loomwork tenant, read through `@loomwork-cms/client`, while the developer guide stays Markdown in this
repository, versioned with the code.

| What | Where it comes from | Rendered |
|------|---------------------|----------|
| Home, features, demos, starters, pricing, community, roadmap themes, samples intro, contact, blog | The Loomwork tenant (content: [`samples/loomwork-site`](../samples/loomwork-site)) | On request, cached in memory |
| Quick starts `/start/<framework>/` | CMS page type `quick-start` | On request |
| Developer guide `/docs/` | `src/content/docs/*.md` | At build time |
| `/changelog/` | `CHANGELOG.md` | At build time |
| Roadmap spec table | `specs/*.md`, `specs/implemented/*.md` | At build time (with the CMS themes on request) |
| `/samples/` downloads and `index.json` | `samples/dist/*.loomwork.json` (`scripts/prepare-samples.mjs`) | At build time |
| `/privacy/` | The analytics and Turnstile settings that are on (`src/lib/loomwork/privacy.ts`) | On request |

## Develop

The site needs a Loomwork API with the `loomwork-site` content. Two ways to get one:

```bash
# 1. A fixture CMS serving samples/loomwork-site (no database, no Docker)
pnpm website:fixture                      # prints LOOMWORK_API_URL and LOOMWORK_READ_TOKEN
LOOMWORK_API_URL=http://127.0.0.1:4400 LOOMWORK_READ_TOKEN=<printed> pnpm website:dev

# 2. A real Loomwork: load the content into an environment, then use its read key
pnpm samples:load loomwork-site --api http://localhost:3800 --key <write key>
LOOMWORK_API_URL=http://localhost:3800 LOOMWORK_READ_TOKEN=cms_read_… pnpm website:dev
```

`pnpm website:dev` serves http://localhost:4321. Settings can also go in `website/.env` (see `.env.example`). In
development content is never cached.

## Build, test, run

```bash
pnpm website:build      # builds the clients and sample packages, astro build, Pagefind → website/dist
pnpm website:test       # unit tests (Vitest), then the built-site checks
pnpm website:start      # node dist/server/entry.mjs (PORT, HOST)
```

`pnpm website:test` runs two suites:

- `tests/unit/*.test.ts` (Vitest): the content cache, the content model, conversion events, the visitor login
  block, the spec parser, sample downloads, the revalidation webhook, the 503 page, the build preflight, sitemaps,
  and that `src/lib/loomwork/` matches the starters' shared core.
- `tests/site.test.mjs` (`node:test`, needs a build): starts the built server against the fixture CMS
  (`tests/fixtures/cms-server.mjs`, ports 4403–4405), crawls every page and checks each one for a title, meta
  description, canonical URL, Open Graph and X tags with a 1200×630 share image, valid JSON-LD, a single `<h1>`,
  internal links and `#fragments`, sitemap coverage, robots.txt, llms.txt, llms-full.txt and RSS, and that the site
  never names other CMS products and never leaks keys. Then it checks the behaviour: caching and the webhook, the
  last good copy when the CMS goes down, the loud 503 on a fresh server, the form proxy, sample downloads and
  analytics settings.

## How it talks to Loomwork

- **Reads** use the read key, server side only (`src/lib/cms/index.ts`). Every read goes through the content cache
  (`src/lib/cms/cache.ts`): 5 minutes (`LOOMWORK_CACHE_TTL`), shared in-flight loads.
- **Revalidation:** add a webhook in Loomwork (Settings → Webhooks) pointing at
  `https://www.loomwork.link/api/revalidate` with the page, post, collection item and form events and the secret in
  `LOOMWORK_WEBHOOK_SECRET`. A correctly signed call (`X-CMS-Signature`, HMAC-SHA256 of `{timestamp}.{body}`) makes
  the whole cache stale; the next request renders fresh content.
- **When the CMS is down,** the last good copy of every page is served (and the failure logged). A server that has
  never reached the CMS answers 503 with a "Content temporarily unavailable" page and logs the reason; the docs,
  changelog and privacy page keep working. If `LOOMWORK_API_URL` is set at build time, `astro build` fails unless
  the CMS serves the home page (`src/integrations/preflight.mjs`).
- **Forms:** `/contact/` renders the CMS form `contact`, and the footer and blog the form `newsletter`, with the
  shared forms engine. The browser posts to this site's `/api/forms/<key>`, which calls the forms API with the
  server-held key (Turnstile and rate limits see the visitor's address).
- **Redirects** managed in Loomwork are applied by the middleware. Pages always end with a slash.
- **Share images** for CMS pages are drawn on request from their current title (`/og/<page>.png`); docs and the
  changelog have prerendered ones.

## Content model (`samples/loomwork-site`)

| Kind | Key | What |
|------|-----|------|
| Page type | `home` | Hero (eyebrow, headline, light and dark illustration, two calls to action) and sections |
| Page type | `landing-page` | The same, for features, demos, starters, pricing, community, roadmap, samples and blog |
| Page type | `contact-page` | Contact page with the form heading and intro |
| Page type | `quick-start` | One per framework: framework and matching demo (references), steps (repeater: title, text, command), deploy notes |
| Collection | `features` | Name, status (Available, Partly available, In development), summary, points, light and dark image, guide link |
| Collection | `frameworks` | The five starters: tagline, rendering, hosts, client, port, run command, logo |
| Collection | `demos` | The live demos: business, URL, framework (reference), sample set, summary, features shown, screenshot, source |
| Collection | `faqs` | Questions and answers by topic (pricing and licensing) |
| Forms | `contact`, `newsletter` | Published, routed to info@loomwork.link |
| Posts | | The blog, with authors, categories and tags |

Section types: the core ones (`rich_text`, `feature_grid`, `image_text`, `gallery`, `stats`, `quote`, `cta_banner`,
`faq_list`) plus `card_grid`, `illustrated_text`, `steps`, `code_sample`, `collection_list` (features, frameworks or
demos as cards or in detail), `plan`, `roadmap_list`, `link_cards`, `try_cms` and `newsletter`
(`src/components/Section.astro`).

## Environment

| Variable | Purpose |
|----------|---------|
| `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` | The Loomwork tenant's Production environment (required at run time) |
| `LOOMWORK_WEBHOOK_SECRET` | Secret of the revalidation webhook |
| `LOOMWORK_CACHE_TTL` | Seconds content stays cached (default 300) |
| `LOOMWORK_ADMIN_URL`, `SHOWCASE_VISITOR_EMAIL`, `SHOWCASE_VISITOR_PASSWORD_PUBLIC` | "Try the CMS": the read-only visitor login. Without the password the block says "Ask for access" |
| `POSTHOG_KEY`, `POSTHOG_HOST`, `LOOMWORK_SITE_ID` | PostHog in its cookieless mode (`cookieless_mode: 'always'`; the PostHog project needs Settings → Web analytics → Cookieless tracking on, or PostHog drops the events); `site` property on every event (`www`) |
| `PLAUSIBLE_DOMAIN`, `GA4_MEASUREMENT_ID`, `GTM_CONTAINER_ID` | Other analytics providers (GA4 and GTM show a cookie banner) |
| `TURNSTILE_SITE_KEY` | Cloudflare Turnstile on forms |
| `LOOMWORK_FORM_FILES` | What a form's file fields do: `upload` (the default; the file goes through `POST /api/forms/<key>/files` to the forms API, 10 MB at most), `demo` (a picker for demonstration, nothing is uploaded) or `off` (a note, no upload route) |
| `LOOMWORK_DEMO_FILES` | `true` means `demo`, whatever `LOOMWORK_FORM_FILES` says. www.loomwork.link has it set, so its file fields demonstrate the picker and take no files until it is removed |
| `PORT`, `HOST` | The server (default 4321, `0.0.0.0` in Docker) |

## Conversion events

Calls to action are tracked with the analytics `track()` helper: `src/lib/cta.ts` maps a link's target to an event
(`cta_start` with the framework, `cta_demos` with the demo, `cta_star`, `cta_source`, `cta_quick_start`,
`cta_try_cms`, `sample_download`) and `Button.astro` adds it as `data-track`. Form views, starts and submissions are
tracked by the forms engine.

## Where things are

| Path | What |
|------|------|
| `src/pages/` | Routes. On request by default; `export const prerender = true` on the docs, changelog, robots.txt, llms-full.txt and their images |
| `src/components/Section.astro` | Every CMS section type |
| `src/lib/cms/` | CMS access, cache, content model, revalidation, preflight, 503 page |
| `src/lib/loomwork/` | The starters' framework-neutral core (forms, analytics, privacy), copied from `starters/astro`; keep it identical |
| `src/content/docs/` | Developer guide. Sidebar order in `src/lib/site.ts` (`DOCS_SIDEBAR`) |
| `src/lib/og.ts` | Share image generator (opentype.js and sharp) |
| `scripts/prepare-samples.mjs` | Sample packages and `index.json` into `public/samples/` (before each build) |
| `tests/fixtures/cms-server.mjs` | The fixture CMS |
| `public/images/` | Generated graphics and screenshots (`pnpm website:graphics`, `pnpm website:screenshots`); the CMS content uses copies of them |

### Adding a docs page

1. Add `src/content/docs/<slug>.md` with `title`, `description` (up to 170 characters), optional `nav` and `updated`.
2. Add `<slug>` to a group in `DOCS_SIDEBAR` in `src/lib/site.ts`.
3. Build and test. The page gets its share image, JSON-LD, sitemap entry, search entry and llms.txt line.

### Changing marketing content

Edit it in the Loomwork tenant. To change what a fresh install gets, edit `samples/loomwork-site` and run
`pnpm samples:test`. New section types need a case in `Section.astro` and a component in
`samples/loomwork-site/content/schema.json`.

### Writing rules

- Plain, confident, practical. Describe alternatives by category; never name other CMS products (the tests enforce
  this).
- Only claim what the code does. Mark unfinished features "In development" or "Coming soon".
- Saffron is an accent: never use it for text on light backgrounds.

## Deploy (Railway)

`railway.json` builds `website/Dockerfile` from the repository root (it needs the workspace packages, `samples/`,
`specs/` and `CHANGELOG.md`; `Dockerfile.dockerignore` sets the context). The container listens on `$PORT` and
Railway checks `/robots.txt`. Set the variables above on the service, point `www.loomwork.link` at it (the apex
redirects to www in Cloudflare), and add the revalidation webhook in the Loomwork tenant.

## Fonts and licenses

Space Grotesk and Inter are self-hosted from `@fontsource` packages under the SIL Open Font License 1.1, listed as
reviewed exceptions in `scripts/license-exceptions.json`; everything else is MIT, Apache-2.0 or similar. Run
`pnpm license:audit` from the root after changing dependencies.

The site uses Astro 6 rather than 7: Astro 7 needs Vite 8, which would also change the Vite version resolved for the
API and Admin UI test tooling in this workspace.
