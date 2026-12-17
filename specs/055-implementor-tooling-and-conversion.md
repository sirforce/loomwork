# 055: Implementor tooling, starter features and the conversion site

Status: planned for 1.0 (December 2026)

## Goal

loomwork.link exists to turn visitors into implementors. This spec covers:
- the starter code and tooling that get an implementor from "interested" to a working site in minutes;
- the website pages that make that path obvious.

## 1. Scaffolder and codegen

- **`create-loomwork-site`** (`packages/create-loomwork-site`, MIT; `npx create-loomwork-site`):
  - interactive or with flags (`--framework nextjs|astro|nuxt|sveltekit|aspnetcore`, `--sample <set>`,
    `--dir`);
  - copies the chosen starter from the published package (from the repository when developing), replaces
    `workspace:*` dependencies with published versions, writes `.env.example` and `.env`, and copies `AGENTS.md`;
  - prints the next steps (`docker compose up` or `pnpm demo <sample>`, then `dev`);
  - tests: snapshot of the generated file tree for each framework.
- **`loomwork` CLI** (`packages/cli`, MIT): `loomwork codegen`
  - generates TypeScript types (`loomwork.d.ts`) or C# records (`--lang csharp`) from the content model
    (`/v2/admin/page-types/`, `/v2/admin/collections/`) and the published forms;
  - `--check` fails CI when the types are out of date;
  - the starters adopt the generated types where they help.

## 2. One-click deploy and dev containers

- A deploy button (Railway, using a template file) in each starter's README.
- `.devcontainer/` at the root, for GitHub Codespaces:
  - Docker in Docker, Node, pnpm and .NET;
  - on create, `pnpm install`;
  - forwarded ports for the API, the Admin UI and one starter;
  - a README badge, "Open in Codespaces".

## 3. Starter site features (all five, consistent)

Each feature is driven by CMS content and covered by tests:
- **Site search** (`/search`, the search APIs), with a results page and an empty state.
- **Locale switcher** (when the environment has several locales, using hreflang alternates).
- **Taxonomy:** tag, category and author pages, with pagination and filtering on listing pages.
- **Related content** (references, falling back to shared tags).
- **Newsletter sign-up** (a CMS form, `newsletter`, rendered with the forms engine).
- **Social share images** (per item from the `seo` block, with a generated fallback).
- **Error pages:** 404 and 500 pages that match each site's design.
- **Analytics:** the provider layer from spec 052.

## 4. Live preview and quality checks

- **"Edit in Loomwork":** in preview mode, a floating link on each item opens the item in the Admin UI. Its URL
  comes from `LOOMWORK_ADMIN_URL` plus the item's deep link (spec 030).
- **Playwright end-to-end template** in each starter (home, a content page, search, contact form, 404), runnable
  against the demo stack.
- **Lighthouse CI budgets** (performance, accessibility 95 or higher, SEO 100) as a template config with an npm
  script.
- **Error monitoring adapter example:** a generic `reportError(error, context)` hook with a documented
  open-source error-tracking client example, off by default.

## 5. Conversion website

- **Live demo gallery** (`/demos/`): the five demos with screenshots, framework, the sample business, the
  features each one shows, and links to the live site and its source.
- **Framework quick starts** (`/start/<framework>/`): copy-ready commands, a 10-minute walkthrough (scaffold, run,
  edit content, see it change, deploy) and the matching demo.
- **Newsletter:** a sign-up form (the CMS form `newsletter`) in the footer and on the blog, stored in the CMS and
  routed to info@loomwork.link. No mailing-list provider for now.
- **Roadmap** (`/roadmap/`, from the specs' status) and **changelog** (`/changelog/`, rendered from
  `CHANGELOG.md` at build time).
- **Calls to action** throughout: "Start with <framework>", "See the demos", "Star on GitHub". Each is tracked as
  a conversion event through the analytics `track()` helper.
