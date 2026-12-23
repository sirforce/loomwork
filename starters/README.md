# Loomwork starters

Five complete websites that read their content from a Loomwork environment. Pick the framework you want to work
in, point it at an API URL and a read key, and it renders whatever content model that environment has: page types,
collections, posts, forms, navigation, SEO files. None of them is tied to one sample set.

| Starter | Framework | Folder | Guide | For coding agents |
|---|---|---|---|---|
| Next.js | Next.js 16 (App Router), React 19 | [`nextjs/`](nextjs/) | [README](nextjs/README.md) | [AGENTS.md](nextjs/AGENTS.md) |
| Astro | Astro 7 | [`astro/`](astro/) | [README](astro/README.md) | [AGENTS.md](astro/AGENTS.md) |
| Nuxt | Nuxt 4, Vue 3 | [`nuxt/`](nuxt/) | [README](nuxt/README.md) | [AGENTS.md](nuxt/AGENTS.md) |
| SvelteKit | SvelteKit 3, Svelte 5 | [`sveltekit/`](sveltekit/) | [README](sveltekit/README.md) | [AGENTS.md](sveltekit/AGENTS.md) |
| ASP.NET Core | Razor Pages, target frameworks `net8.0` and `net11.0` | [`aspnetcore/`](aspnetcore/) | [README](aspnetcore/README.md) | [AGENTS.md](aspnetcore/AGENTS.md) |

The starters are MIT licensed ([LICENSE](LICENSE)), so a site built from one is yours. The Loomwork server they
read from is AGPL-3.0 with a commercial license; see [LICENSING.md](../LICENSING.md).

## Three families

The starters were written as three code bases, which is why some names and features differ between them:

- **Next.js and Astro** share one framework-neutral core: `nextjs/src/lib/loomwork/` and `astro/src/lib/loomwork/`
  hold the same files, byte for byte. It builds a page model (routing, sections, forms, commerce, themes) that each
  framework's components render. Built on the `@loomwork-cms/client` TypeScript client.
- **Nuxt and SvelteKit** share another core: `nuxt/shared/loomwork/` and `sveltekit/src/lib/loomwork/`, also the
  same files byte for byte (each adds its own server loader beside it). Built on `@loomwork-cms/client` too.
- **ASP.NET Core** is its own code base in C#, on the [`Loomwork.Client`](../packages/dotnet/) .NET client. Parts
  of it are ports of the TypeScript cores (themes, banners, social links, the form engine), pinned by tests.

Change a shared core file in both starters of its family.

## What each starter does

**yes** means the starter has code written for it. **generic** means the content still shows, rendered field by
field from the schema, without a layout of its own. **no** means it is not there.

| | Next.js | Astro | Nuxt | SvelteKit | ASP.NET Core |
|---|---|---|---|---|---|
| Framework version | Next.js 16, React 19 | Astro 7 | Nuxt 4, Vue 3 | SvelteKit 3, Svelte 5 | `net8.0` and `net11.0` (.NET 11 SDK to build) |
| Development port | 4100 | 4101 | 4200 | 4201 | 4300 |
| Rendering | on request, cached (ISR); prerendering optional | prerendered by default; on request with `LOOMWORK_ADAPTER=node` | on request, cached | on request, cached | on request, output-cached |
| Any page type or collection, from the schema | yes | yes | yes | yes | yes |
| Core sections (rich text, feature grid, image and text, gallery, stats, quote, call to action, FAQ list) | yes | yes | yes | yes | yes |
| Motion sections (parallax hero, pinned sequence, exploded view, image sequence, counters, story band, colour switcher, feature spotlight) | yes | yes | generic | generic | generic |
| Showcase sections (video hero, mix list with audio player, streaming embeds, event calendar, theme nights, pricing packages, case studies, testimonials, press-kit download, anchor navigation, embedded form) | generic | generic | yes | yes | generic |
| Forms (multi-step, conditions, Turnstile) | yes | yes | yes | yes | yes, rendered on the server |
| File uploads in forms (`LOOMWORK_FORM_FILES`: `upload` by default, `demo`, `off`; a demo site is `off` unless told `upload`) | yes: through the site's `POST /api/forms/{key}/files`, with progress; multipart without JavaScript | yes, with `LOOMWORK_ADAPTER=node`: the same | yes: the same route | yes: the same route | yes: the form posts multipart to its own page, rendered on the server |
| Draft preview | yes | yes, with `LOOMWORK_ADAPTER=node` | yes | yes | yes |
| Revalidation webhook (`/api/revalidate`) | yes | yes, with `LOOMWORK_ADAPTER=node` (or a rebuild hook, `LOOMWORK_BUILD_HOOK_URL`) | yes | yes | yes |
| Localization (`/{locale}/…`, language switcher, hreflang) | yes | yes | yes | yes | yes |
| Site search | no | no | no | no | no |
| Commerce (product pages, cart, hosted checkout) | yes | yes | yes | yes | yes |
| Members-only content | yes: a working example (`/members`, sign-in routes) | no: steps in the README | no: steps in the README | no: steps in the README | no: steps in the README |
| Site themes and self-hosted fonts | yes | yes | yes | yes | yes |
| Notification banners, social links, share bar, lightbox | yes | yes | yes | yes | yes |
| SEO files (`robots.txt`, sitemaps, `llms.txt`, `llms-full.txt`, `rss.xml`) | yes | yes | yes | yes | yes |
| Redirects from the CMS | yes | yes | yes | yes | yes |
| Analytics (PostHog, Plausible, GA4, Tag Manager; consent for the last two) | yes | yes | yes | yes | yes |
| Content-Security-Policy | yes, without `script-src` | yes, without `script-src` | yes, `script-src` with `'unsafe-inline'` | yes, `script-src` with `'unsafe-inline'` | yes, `script-src 'self'` (no inline scripts) |
| Demo mode (`LOOMWORK_DEMO=true`) | yes | yes | yes | yes | yes |

A section type a starter has no component for is never dropped: it falls back to the generic renderer. So every
starter shows every sample set, but the two sets built around special sections look as intended only in the
family that has them.

## Sample sets and the live demos

`samples/` holds eight content sets. Every set mixes the core sections, which all five starters have components
for, with section types of its own (a menu list, a comparison table, a team grid …), which every starter renders
from the schema. For five sets that is all there is, so they look alike in any starter. Three sets have
sections that only one family has components for:

| Sample set | What it is | Its special sections have components in | Rendered from the schema in |
|---|---|---|---|
| `ember-and-oak` | coffee roaster | no special sections | |
| `wayfarer-journal` | travel journal | no special sections | |
| `harbor-table` | restaurant | no special sections | |
| `relay` | software product | pricing and comparison tables: Nuxt, SvelteKit | Next.js, Astro, ASP.NET Core |
| `northlight-studio` | agency | no special sections | |
| `loomwork-site` | the content of www.loomwork.link (that site is [`website/`](../website/), not a starter) | no special sections | |
| `volta` | product launch, motion sections | Next.js, Astro | Nuxt, SvelteKit, ASP.NET Core |
| `halcyon-hart` | DJ, showcase sections | Nuxt, SvelteKit | Next.js, Astro, ASP.NET Core |

The live demos (from [`scripts/showcase/showcase.json`](../scripts/showcase/showcase.json)):

| Demo | Sample set | Starter |
|---|---|---|
| coffee.loomwork.link | `ember-and-oak` | Next.js |
| travel.loomwork.link | `wayfarer-journal` | Astro |
| restaurant.loomwork.link | `harbor-table` | Nuxt |
| saas.loomwork.link | `relay` | SvelteKit |
| agency.loomwork.link | `northlight-studio` | ASP.NET Core |
| dj.loomwork.link | `halcyon-hart` | SvelteKit |
| launch.loomwork.link | `volta` | Astro |

## Names that differ between starters

These grew apart between the families. They are documented here, not unified, because deployed sites use them.
Everything else (`LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN`, `LOOMWORK_PREVIEW_TOKEN`, `LOOMWORK_PREVIEW_SECRET`,
`LOOMWORK_WEBHOOK_SECRET`, `SITE_URL`, `LOOMWORK_API_INTERNAL_URL`, `LOOMWORK_DEMO`, `LOOMWORK_FORM_FILES`,
`LOOMWORK_DEMO_FILES`,
`TURNSTILE_SITE_KEY`, the
analytics settings, `/api/preview`, `/api/revalidate`) is the same in all five. Each starter's `.env.example` has
its full list.

| | Next.js | Astro | Nuxt | SvelteKit | ASP.NET Core |
|---|---|---|---|---|---|
| Env file for local work | `.env.local` | `.env.local` (or `.env`) | `.env` | `.env` | `.env`; falls back to the repository's `.env.demo` |
| Media origin | `LOOMWORK_MEDIA_ORIGINS` (comma-separated; hosts the image optimizer accepts; default: the API's origin) | `LOOMWORK_MEDIA_ORIGINS` (same) | `LOOMWORK_MEDIA_ORIGIN` (one origin, added to the Content-Security-Policy) | `LOOMWORK_MEDIA_ORIGIN` (same) | none: images are allowed from any https host |
| Cache lifetime | `LOOMWORK_REVALIDATE`, seconds (default 3600) | `LOOMWORK_CACHE_TTL`, seconds (default 300) | fixed: 60 seconds in memory | fixed: 60 seconds in memory | `Starter:CacheSeconds` in `appsettings.json` (default 300; `Starter__CacheSeconds` as an environment variable) |
| Form submit route | `POST /api/forms/{key}` | `POST /api/forms/{key}` | `POST /api/forms/{key}/submit` | `POST /api/forms/{key}/submit` | none: the form posts back to its own page (`/contact`, `/forms/{key}`) |
| Form file upload route (only with `LOOMWORK_FORM_FILES=upload`) | `POST /api/forms/{key}/files?field=` | `POST /api/forms/{key}/files?field=` | `POST /api/forms/{key}/files?field=` | `POST /api/forms/{key}/files?field=` | none: the file travels with the form's post |
| Exit-preview route | `/api/exit-preview` | `/api/exit-preview` | `/api/exit-preview` | `/api/exit-preview` | `/api/preview/exit` |
| Extra page types and collections | `LOOMWORK_PAGE_TYPES`, `LOOMWORK_COLLECTIONS` (only if discovery misses one) | `LOOMWORK_PAGE_TYPES`, `LOOMWORK_COLLECTIONS` (same) | none: read from the schema | none: read from the schema | none: read from the schema |
| Admin UI may frame the site (`frame-ancestors`) | `LOOMWORK_ADMIN_ORIGIN` | `LOOMWORK_ADMIN_ORIGIN` | `LOOMWORK_ADMIN_ORIGIN` (or `NUXT_LOOMWORK_ADMIN_ORIGIN`) | `LOOMWORK_ADMIN_ORIGIN` | none: `frame-ancestors 'self'` |
| Video hosts allowed in rich text | fixed list in code (YouTube, Vimeo) | fixed list in code (YouTube, Vimeo) | fixed list in code (YouTube, Vimeo) | fixed list in code (YouTube, Vimeo) | `LOOMWORK_EMBED_HOSTS` (default: YouTube, Vimeo) |
| Health check for a host | `/robots.txt` | `/robots.txt` | `/robots.txt` | `/robots.txt` | `/healthz` |

## Start a site

**A new project** (the published generator; it copies a starter, swaps the workspace packages for the published
ones and can add sample content):

```bash
npx create-loomwork-site
```

See [`packages/create-loomwork-site`](../packages/create-loomwork-site/README.md) for its options.

**Inside this repository**, start a demo stack with a sample set, then the starter:

```bash
pnpm install
pnpm demo ember-and-oak        # needs Docker: API on http://localhost:3960, writes .env.demo with the URL and keys
pnpm demo:down                 # when you are done: stops and deletes the demo stack
```

| Starter | Settings | Run | Opens on |
|---|---|---|---|
| Next.js | copy `nextjs/.env.example` to `nextjs/.env.local`, paste the values from `.env.demo` | `pnpm starters:nextjs` | http://localhost:4100 |
| Astro | copy `astro/.env.example` to `astro/.env.local`, paste the values | `pnpm starters:astro` | http://localhost:4101 |
| Nuxt | copy `nuxt/.env.example` to `nuxt/.env`, paste the values | `pnpm starters:nuxt` | http://localhost:4200 |
| SvelteKit | copy `sveltekit/.env.example` to `sveltekit/.env`, paste the values | `pnpm starters:sveltekit` | http://localhost:4201 |
| ASP.NET Core | nothing: it reads `.env.demo` itself | `pnpm starters:aspnetcore` | http://localhost:4300 |

The demo stack (API on port 3960) is separate from the product stack that `docker compose up` starts (API on port
3800); a starter works with either, through `LOOMWORK_API_URL`.

Tests: `pnpm starters:test` (the four JavaScript starters) and `pnpm starters:aspnetcore:test`.

Deploying: each starter has a `Dockerfile` and a `railway.json`, and a "Deploy" section in its README. See also
[`deploy/railway/starters.md`](../deploy/railway/starters.md).
