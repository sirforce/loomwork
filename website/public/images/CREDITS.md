# Image credits: website/public/images

Every image in this folder was made for Loomwork. There are no stock photos and no
third-party logos. Framework names appear only as plain text set in the Loomwork brand
typefaces. `src/lib/images.ts` lists each image with its alt text, size and purpose.

## Generated graphics

Made by `website/scripts/render-graphics.mjs` (`pnpm --filter website graphics`), from
`brand/tokens.json` and the Weave mark. Text is drawn as vector paths from Space Grotesk
and Inter (SIL Open Font License 1.1, from `@fontsource`), and the WebP files are
rendered with sharp (Apache-2.0). Each graphic has a light and a dark variant
(`-light` and `-dark`), as SVG (the source) and WebP (for pages).

| Folder | Images | What they show |
|--------|--------|----------------|
| `hero/` | `hero` | A content model woven like cloth, its threads running out to a website, an app and an AI agent |
| `features/` | `content-modeling`, `environments`, `seo-aeo`, `forms-workflow`, `export-backup`, `starters`, `mcp-agents`, `open-source` | One illustration for each main feature area |
| `diagrams/` | `architecture`, `forms-pipeline` | How the containers fit together, and how a form submission is processed |
| `how-it-works/` | `step-1-run`, `step-2-model`, `step-3-write`, `step-4-deliver` | The four steps from `docker compose up` to a live site |
| `frameworks/` | `next-js`, `astro`, `nuxt`, `sveltekit`, `asp-net-core` | Typographic starter badges (names only, no logos) |

The hero and the two diagrams are also copied to `marketing/assets/diagrams/` as SVG and
as 2× PNG for slides and posts.

They are part of the website and share its license; the Loomwork name and Weave mark
are covered by `TRADEMARKS.md`.

## Screenshots

Captured with Playwright by `website/scripts/capture-screenshots.mjs`
(`pnpm --filter website screenshots`) from a local demo stack (`scripts/demo-stack.sh`)
loaded with the Ember & Oak Coffee sample set. Demo content only; API key values are
masked before capture.

| Folder | Images | Source |
|--------|--------|--------|
| `screenshots/admin/` | `dashboard`, `pages`, `page-editor`, `page-seo`, `posts`, `collections`, `media`, `environments`, `api-keys`, `backups`, `seo-settings`, `seo-audit` (light and dark, 1440×900) | The Loomwork Admin UI |
| `screenshots/sites/` | `coffee-home`, `coffee-product`, `coffee-brew-guide` (desktop 1440×900, mobile 390×844 at 2×) | The Next.js starter showing the Ember & Oak Coffee sample set |

Photos visible inside the screenshots come from the sample sets and are credited in
`samples/ember-and-oak/media/CREDITS.md` (CC0 or public domain). The sample businesses
and people are fictional.
