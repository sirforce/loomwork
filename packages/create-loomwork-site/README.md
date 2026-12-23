# create-loomwork-site

Start a website on [Loomwork](https://loomwork.link), the open-source headless CMS, from one of its five
starter kits.

> Version 0.x: early releases. Minor versions may change the API until 1.0; pin a version and read the
> [changelog](https://github.com/sirforce/loomwork/blob/main/CHANGELOG.md) before upgrading.

```bash
npx create-loomwork-site                      # asks for the framework, sample content and folder
npx create-loomwork-site my-site --framework astro --sample harbor-table --yes
pnpm create loomwork-site my-site             # same thing with pnpm
```

| Flag | Values |
|------|--------|
| `--framework` | `nextjs`, `astro`, `nuxt`, `sveltekit`, `aspnetcore` |
| `--sample` | `ember-and-oak`, `wayfarer-journal`, `harbor-table`, `relay`, `northlight-studio`, `halcyon-hart`, `volta` (fictional businesses, for demonstration) or `loomwork-site` (the real content of www.loomwork.link) |
| `--dir` | folder to create (or give it as the first argument) |
| `--yes` | don't ask: defaults are `nextjs`, `ember-and-oak`, `./my-loomwork-site` |
| `--force` | write into a folder that already has files |

Every starter renders every sample set. Two sets are built around sections that only some starters have
dedicated renderers for: `volta`'s motion sections (parallax, scroll sequences) in the Next.js and Astro starters,
`halcyon-hart`'s showcase sections (audio player, events calendar) in the Nuxt and SvelteKit starters. Elsewhere
they render field by field, and the tool says so in one line when you choose such a pair.

## What it does

1. Copies the starter (without `node_modules`, build output or screenshots), including its `.env.example` and
   `railway.json`, and leaves out the tests that read the Loomwork repository's sample sets (the tests of the
   starter's own code stay).
2. Makes it a standalone project: `workspace:*` dependencies become the published versions (`^0.1.0`),
   script steps that build the repository's packages are dropped (the step that copies the theme fonts before
   `dev` and `build` stays), the ASP.NET Core project references the `Loomwork.Client` NuGet package, and the
   `Dockerfile` builds from the project folder. `package.json` gets your folder's name, a neutral description
   and no `license` field: the site is yours. The starter code's MIT licence is in `NOTICE`.
3. Writes a short `README.md` for the project (commands, settings, where content is fetched, links to the
   documentation and to the starter's full README) and the starter's `AGENTS.md` without the parts that only
   apply inside the Loomwork repository.
4. Writes `.env` from `.env.example` for the local demo stack: fresh random `LOOMWORK_PREVIEW_SECRET` and
   `LOOMWORK_WEBHOOK_SECRET`, `LOOMWORK_API_URL=http://localhost:3960`, and, in the starters that read them,
   `LOOMWORK_ADMIN_ORIGIN=http://localhost:3961` (lets the Admin UI's preview frame the site) and the media
   origin `http://localhost:10160` (`LOOMWORK_MEDIA_ORIGINS` in Next.js and Astro, `LOOMWORK_MEDIA_ORIGIN` in
   Nuxt and SvelteKit). When it finds a `.env.demo` for the same sample set (written by `pnpm demo` in a
   Loomwork checkout, looked for in the current folder and the checkout), it copies the API keys too;
   otherwise `LOOMWORK_READ_TOKEN` and `LOOMWORK_PREVIEW_TOKEN` are left empty, with a comment saying where to
   get them. It only sets variables the starter's `.env.example` names.
5. Prints the next steps.

It never writes into a folder that has files unless you pass `--force` (a folder holding only `.git` counts
as empty).

## Next steps

```bash
# In a Loomwork checkout: a local API and Admin UI with the sample content, keys in .env.demo
pnpm demo harbor-table
# In your new site
cd my-site && pnpm install && pnpm dev
```

`.env` points at that demo stack (API `:3960`, Admin UI `:3961`, media `:10160`). To use the whole product
without sample content instead (`docker compose up` in a checkout: API `:3800`, Admin UI `:3801`, media
`:10000`), set these in `.env` and create the keys in its Admin UI (**Settings → API Keys**):

```bash
LOOMWORK_API_URL=http://localhost:3800
LOOMWORK_MEDIA_ORIGINS=http://localhost:10000    # Next.js, Astro; LOOMWORK_MEDIA_ORIGIN in Nuxt, SvelteKit
LOOMWORK_ADMIN_ORIGIN=http://localhost:3801      # not read by the ASP.NET Core starter
```

The ASP.NET Core starter needs only `LOOMWORK_API_URL` (and the keys).

## Developing

Inside the Loomwork repository the scaffolder copies `starters/<framework>` directly, so it always
matches the current starters. `pnpm build` bundles the starters into `templates/` (one JSON file per
framework, plus `versions.json` with the published packages' versions and the starters' `LICENSE`) for the
published package. Run it again whenever a starter changes. `tests/standalone.test.ts` checks a generated
project against the real starters (scripts, `Dockerfile`, `.env` names, README and `AGENTS.md`), so a change to
a starter's `Dockerfile` or environment variables shows up there.

```bash
pnpm --filter create-loomwork-site test
pnpm create-site my-site --framework nuxt     # from the repository root
```

MIT licensed.
