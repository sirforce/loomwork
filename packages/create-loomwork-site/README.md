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
| `--sample` | `ember-and-oak`, `wayfarer-journal`, `harbor-table`, `relay`, `northlight-studio` (all fictional businesses, for demonstration) |
| `--dir` | folder to create (or give it as the first argument) |
| `--yes` | don't ask: defaults are `nextjs`, `ember-and-oak`, `./my-loomwork-site` |
| `--force` | write into a folder that already has files |

## What it does

1. Copies the starter (without `node_modules`, build output or screenshots), including its `README.md`,
   `AGENTS.md` (when the starter has one), `.env.example` and `railway.json`.
2. Makes it a standalone project: `workspace:*` dependencies become the published versions (`^0.1.0`),
   scripts that build the monorepo's client are dropped, the ASP.NET Core project references the
   `Loomwork.Client` NuGet package, and the `Dockerfile` builds from the project folder.
3. Writes `.env` from `.env.example`: fresh random preview and webhook secrets, the sample set and the
   local demo stack's URLs. When it finds a `.env.demo` for the same sample set (written by `pnpm demo` in a
   Loomwork checkout, looked for in the current folder and the checkout), it copies the API keys too.
4. Prints the next steps.

It never writes into a folder that has files unless you pass `--force` (a folder holding only `.git` counts
as empty).

## Next steps

```bash
# In a Loomwork checkout: a local API and Admin UI with the sample content, keys in .env.demo
pnpm demo harbor-table
# In your new site
cd my-site && pnpm install && pnpm dev
```

The starters' sample-set tests (`tests/…samples…`) render every sample route from the Loomwork
repository's `samples/` folder; outside the repository they have nothing to read, so keep them as
examples or delete them.

## Developing

Inside the Loomwork repository the scaffolder copies `starters/<framework>` directly, so it always
matches the current starters. `pnpm build` bundles the starters into `templates/` (one JSON file per
framework, plus `versions.json`) for the published package.

```bash
pnpm --filter create-loomwork-site test
pnpm create-site my-site --framework nuxt     # from the repository root
```

MIT licensed.
