---
title: Command line tools
nav: CLI tools
description: Start a site from a starter with create-loomwork-site, generate TypeScript or C# types from your content model with loomwork codegen, and the repository's scripts.
updated: 2026-12-23
---

Two command line tools help you build on Loomwork, both MIT licensed: `create-loomwork-site` starts a new site from
one of the five starters, and `loomwork codegen` (in `@loomwork-cms/cli`) generates types from your content model and
forms. The repository also has scripts for running demos and loading sample content.

## Start a site: create-loomwork-site

```bash
npx create-loomwork-site                      # asks for the framework, sample content and folder
npx create-loomwork-site my-site --framework astro --sample harbor-table --yes
pnpm create loomwork-site my-site             # the same with pnpm
```

| Flag | Values |
|------|--------|
| `--framework`, `-f` | `nextjs`, `astro`, `nuxt`, `sveltekit`, `aspnetcore` |
| `--sample`, `-s` | `ember-and-oak`, `wayfarer-journal`, `harbor-table`, `relay`, `northlight-studio`, `halcyon-hart`, `volta` (fictional businesses) or `loomwork-site` (the real content of www.loomwork.link) |
| `--dir`, `-d` | The folder to create (or give it as the first argument) |
| `--yes`, `-y` | Don't ask: defaults are `nextjs`, `ember-and-oak`, `./my-loomwork-site` |
| `--force` | Write into a folder that already has files |
| `--help`, `--version` | |

Every starter renders every sample set. `volta` is built around motion sections, which the Next.js and Astro
starters have dedicated renderers for, and `halcyon-hart` around showcase sections (audio player, events calendar),
which the Nuxt and SvelteKit starters have; the other starters render those sections field by field, and the tool
says so when you choose such a pair.

It:

1. copies the starter, with its `.env.example` and `railway.json`, without the tests that read the Loomwork
   repository's sample sets;
2. makes it a standalone project: workspace dependencies become published versions, script steps that build the
   repository's packages are dropped, the ASP.NET Core project references the `Loomwork.Client` NuGet package, and
   the `Dockerfile` builds from the project folder. `package.json` has your folder's name and no `license` field (the
   site is yours; the starter code's MIT licence is in `NOTICE`);
3. writes a short `README.md` for the project and the starter's `AGENTS.md` without the parts that only apply inside
   the Loomwork repository;
4. writes `.env` from `.env.example` for the local demo stack (`pnpm demo`, below): fresh random
   `LOOMWORK_PREVIEW_SECRET` and `LOOMWORK_WEBHOOK_SECRET`, `LOOMWORK_API_URL=http://localhost:3960` and, in the
   starters that read them, `LOOMWORK_ADMIN_ORIGIN=http://localhost:3961` (so the Admin UI's preview can frame the
   site) and the media origin `http://localhost:10160`. It doesn't ask for your keys: when it finds a `.env.demo`
   from `pnpm demo` for the same sample set it copies `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` and
   `LOOMWORK_PREVIEW_TOKEN` from it; otherwise the two keys are left empty for you to fill in from
   **Settings → API Keys** in the Admin UI;
5. prints the next steps.

To run the new site against the whole product without sample content (`docker compose up` in a checkout) instead of
the demo stack, change these in `.env` and create the keys in its Admin UI:

| Variable | Demo stack (`pnpm demo`) | `docker compose up` | Read by |
|---|---|---|---|
| `LOOMWORK_API_URL` | `http://localhost:3960` | `http://localhost:3800` | every starter |
| `LOOMWORK_MEDIA_ORIGINS` | `http://localhost:10160` | `http://localhost:10000` | Next.js, Astro |
| `LOOMWORK_MEDIA_ORIGIN` | `http://localhost:10160` | `http://localhost:10000` | Nuxt, SvelteKit |
| `LOOMWORK_ADMIN_ORIGIN` | `http://localhost:3961` | `http://localhost:3801` | Next.js, Astro, Nuxt, SvelteKit |

It never writes into a folder that has files unless you pass `--force`. Inside a Loomwork checkout, `pnpm create-site`
runs the same tool against the current starters.

## Generate types: loomwork codegen

`loomwork codegen` reads your page types, collections and the forms you name, and writes one interface (or C#
record) per page type, collection and component, a `ContentTypes` map, and the answers of each form.

```bash
npx @loomwork-cms/cli codegen                                   # loomwork.d.ts from LOOMWORK_API_URL + LOOMWORK_READ_TOKEN
npx @loomwork-cms/cli codegen --out src/loomwork.d.ts --form contact --form newsletter
npx @loomwork-cms/cli codegen --lang csharp --namespace MySite.Content --out Content/LoomworkContent.cs
npx @loomwork-cms/cli codegen --check                           # in CI: exit 1 when the file is out of date
npx @loomwork-cms/cli codegen --input schema.json --out -       # offline, from a JSON model
```

| Option | Default | |
|--------|---------|---|
| `--out <path>` | `loomwork.d.ts` or `LoomworkContent.cs` | `-` prints to standard output |
| `--lang ts\|csharp` | `ts` | TypeScript declarations or C# records for `System.Text.Json` |
| `--namespace <name>` | `Loomwork.Content` | C# only |
| `--form <key>` | `LOOMWORK_FORMS` (comma-separated) | Published forms to type; repeat for more |
| `--check` | | Don't write; exit 1 when the file is missing or different |
| `--api-url`, `--token` | `LOOMWORK_API_URL`, `LOOMWORK_READ_TOKEN` | A read key is enough |
| `--input <file>` | | `{ "page_types": [], "collections": [], "forms": [] }` instead of the API |

Settings come from the environment, then `.env.local` and `.env` in the current folder, so inside a starter
`npx @loomwork-cms/cli codegen` works without options. It calls `GET /v2/admin/page-types/` and
`GET /v2/admin/collections/` (a read key is enough for those two content-model routes) and
`GET /v2/forms/{key}/`. The output is sorted and starts with
`Generated by loomwork codegen — do not edit`, so it diffs cleanly; commit it and run `--check` in CI to catch a
content model that changed under your code.

```ts
import type { ContentTypes, ItemOf, FormAnswersOf } from './loomwork';

const page = await loomwork.pages.get<ContentTypes['pages']['landing-page']>('landing-page', 'about');
const faq: ItemOf<'faqs'> = (await loomwork.collections.list<ContentTypes['collections']['faqs']>('faqs')).data[0]!;
const answers: FormAnswersOf<'contact'> = { name: { first: 'Ada', last: 'L.' }, email: 'ada@example.com', message: 'Hi' };
```

```csharp
var page = await client.Pages.GetAsync<LandingPageFields>(ContentTypes.Pages.LandingPage, "about");
foreach (var section in page.Fields.Sections ?? [])
    if (section.AsRichText() is { } rich) Render(rich.Body);
```

Fields that aren't required are optional and may be `null`; dropdowns and choice questions become unions of their
values; component pickers become unions discriminated by `type`. The full mapping is in the package
[README](https://github.com/sirforce/loomwork/tree/main/packages/cli).

`loomwork codegen` is the only command today.

## Repository scripts

Run these from a Loomwork checkout:

| Command | What it does |
|---|---|
| `pnpm demo <set>` | A local API (`:3960`) and Admin UI (`:3961`) with a sample set loaded (any folder of `samples/`; default `ember-and-oak`); writes the keys to `.env.demo` (`pnpm demo:down` stops it) |
| `pnpm samples:build`, then `pnpm samples:load <set> --api <url> --key <write key>` | Load a sample set into any environment (`--mode merge`, `skip_existing` or `replace`, `--dry-run`) |
| `pnpm --filter admin bootstrap` | Create the super admin and the Demo tenant (idempotent) |
| `pnpm --filter admin admin:create` | Create a super admin interactively |
| `pnpm --filter admin audit:prune` | Delete Admin audit entries past each tenant's retention (see [Audit log](/docs/audit-log/#retention-and-pruning)) |

For AI coding agents, the MCP server and `AGENTS.md` files, see [Build with AI agents](/docs/build-with-ai/).
