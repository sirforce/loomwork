# Loomwork sample content

Complete content sets for fictional businesses. They power the starter kit
demo sites, the screenshots and marketing material, and the live demo. Between
them they use every Loomwork content feature: page types with components,
component pickers and repeaters, collections with references, blog posts with
authors, categories and tags, media and galleries, localization, and full SEO,
sharing and structured data (spec 039).

| Set | Business | What it shows |
|-----|----------|---------------|
| [`ember-and-oak`](ember-and-oak/) | Ember & Oak Coffee, a specialty roaster with three cafés | Shop (Product), brew guides (HowTo), café locations (CafeOrCoffeeShop, opening hours), FAQ, journal, French translations |
| [`wayfarer-journal`](wayfarer-journal/) | Wayfarer Journal, a travel magazine | Long-form photo stories, destinations with coordinates and galleries, day-by-day itineraries (repeaters), four authors |
| [`relay`](relay/) | Relay, a team-scheduling app | SaaS marketing: features, pricing plans, changelog, guides (HowTo), customer stories, comparison by category. Also a template for Loomwork's own site |
| [`harbor-table`](harbor-table/) | Harbor Table, a waterfront restaurant | Menu with dietary flags, events (Event), chefs, seasonal specials, reservations and hours (Restaurant) |
| [`northlight-studio`](northlight-studio/) | Northlight Studio, a design agency | Case studies with galleries and results, services, team, testimonials, careers, journal |
| [`halcyon-hart`](halcyon-hart/) | Halcyon Hart, an event DJ (spec 059) | Video hero, mixes with a persistent player and waveforms, Spotify and Mixcloud embeds behind consent, theme nights, packages with add-ons, an events calendar (Event, .ics) with booked dates, video case studies, a press kit (PDF and ZIP), a booking form with an estimate, a date check and branching |
| [`loomwork-site`](loomwork-site/) | Loomwork's own website, www.loomwork.link (real, not fictional) | A product marketing site: home sections, features, frameworks and quick starts (HowTo), live demos, pricing and licensing, roadmap, FAQ, blog and newsletter. The website renders it from a Loomwork tenant |
| [`volta`](volta/) | Volta One, a fictional electric bike launch | Motion sections (parallax hero, exploded view, 360° scroll scrubber, counters, colour switcher, horizontal story band, cursor spotlight), pre-order deposits in colour × size variants, test-ride booking routed by city, newsletter |

Run `pnpm samples:build` to see the current counts for each set.

Every business, person, place name and quote in the demo sets is made up (`loomwork-site` is the one real site: `"fictional": false` in its `pack.json`, so it has a real https base URL, no demo notices on its forms and no shop catalog). Any
resemblance to a real business or person is a coincidence. Domains use the
reserved `.example` top-level domain.

Social profiles (`site.social`, spec 062) follow the same rule: one placeholder host per network,
`https://<network>.example/<handle>` (for example `https://instagram.example/halcyonhart`), and
`mailto:hello@<site>.example` for email, so no sample ever links to someone's real account. The validator rejects
any other host in a fictional set. `organization.same_as` is left empty so it is derived from the profiles, and no
sample sets `sharing.via` (it would name an X account). `loomwork-site` (www) has no profiles until the owner adds
the real ones.

## Use a set

```bash
pnpm samples:build                       # build every set into samples/dist/<slug>.loomwork.json
pnpm samples:build relay                 # build one set
pnpm samples:test                        # build and validate every set

# Import into an environment of a running API (use that environment's write key)
pnpm samples:load ember-and-oak --api http://localhost:3800 --key <write key> --dry-run
pnpm samples:load ember-and-oak --api http://localhost:3800 --key <write key>
pnpm samples:load ember-and-oak --api http://localhost:3800 --key <write key> --mode replace
```

You can also upload a built package in the Admin UI (Settings → Backups, then Import),
or pick one from the gallery (Settings → Sample content, below).

`--mode merge` (the default) creates what's missing and updates what exists, so loading a set again adds
nothing: page types, collections, pages, posts, authors and taxonomy are matched by slug or key, and media files and
collection items by the origin key the build gives each of them (below). `--mode skip_existing` creates what's
missing and leaves what exists alone. `--mode replace` first deletes the environment's content (a restore),
so only use it on an environment you can wipe. `--dry-run` reports what would
happen and writes nothing. `LOOMWORK_API` and `LOOMWORK_WRITE_KEY` can stand in
for `--api` and `--key`.

The packages (`samples/dist/`) are build output and are not committed.

## Gallery and downloads (spec 058)

```bash
pnpm samples:build      # packages → samples/dist/<slug>.loomwork.json
pnpm samples:index      # samples/dist/index.json and <slug>.preview.png
```

`pnpm samples:index` indexes every package in `samples/dist/`; a set that hasn't been built is simply left out.
The index looks like this (`url` and `preview_image` are relative to the index, so the folder can be served from
anywhere):

```jsonc
{
  "version": 1,
  "generated_at": "2026-12-17T12:00:00.000Z",
  "samples": [
    {
      "name": "Relay",
      "set": "relay",
      "description": "A team-scheduling app …",       // from content/pack.json
      "starter": "sveltekit",                          // from scripts/showcase/showcase.json, or null
      "counts": { "pages": 18, "posts": 12, "items": 49, "media": 76, "forms": 1, … },
      "size": 3771196,                                 // bytes
      "preview_image": "relay.preview.png",            // the set's media/og-default.png
      "sha256": "6456…",                               // of the package file's bytes
      "url": "relay.loomwork.json"
    }
  ]
}
```

Where it is published:

- **Website:** `https://www.loomwork.link/samples/` serves the packages and `index.json`.
- **GitHub releases:** `.github/workflows/release-samples.yml` attaches the packages, preview images and
  `index.json` to every published release (or to a tag you give it when run by hand).

**Admin UI, Settings → Sample content** shows the gallery as cards (preview, description, starter, counts, size).
Pick a sample and a target environment of the active tenant, run a dry run to see what would change, then import
with **merge** or **replace** (replace asks for confirmation). The Admin server reads the package, checks its
sha256 against the index (a mismatch stops the import), and sends it to the API's `POST /v2/admin/import/` with
the environment's write key. Only Admins, Owners and super admins can use it; demo visitors never can.

Where the gallery comes from (Admin UI environment):

| Variable | Default | |
|----------|---------|--|
| `SAMPLES_DIR` | unset | A folder of `*.loomwork.json` packages, with or without an `index.json`. When set, only this folder is read (offline installs, the demo stack). Without an index, entries are built from the packages, and `<set>.preview.png` next to a package is its preview. |
| `SAMPLES_INDEX_URL` | `https://www.loomwork.link/samples/index.json` | The published index, when `SAMPLES_DIR` isn't set. Cached for five minutes. |
| `SAMPLES_MAX_BYTES` | `67108864` (64 MiB) | Largest package the Admin downloads. |

The API's import body limit is `IMPORT_MAX_BYTES` (default 64 MiB; the largest sample, with its video inline, is
about 28 MiB); keep `SAMPLES_MAX_BYTES` at or below it.

## How a set is organized

```
samples/<slug>/
├── content/
│   ├── pack.json          name, source, site settings (spec 039), redirects
│   ├── brand.json         colors, mark and text for the generated graphics
│   ├── schema.json        page types and collections (with their schema.seo)
│   ├── authors.json
│   ├── taxonomy.json      categories and tags
│   ├── pages/<slug>.json  one file per page
│   ├── forms/<key>.json   one file per form (spec 053), published on import
│   ├── posts/<slug>.md    one file per post: JSON front matter + Markdown body
│   │   <slug>.fr.md       a translation of that post
│   └── items/<collection-key>.json   the collection's items, in order
└── media/
    ├── *.jpg              photos (CC0 or public domain), see CREDITS.md
    ├── *.mp4, *.webm      generated video (hero loops, case-study clips): at most 4 MB each
    ├── *.m4a              generated audio (AAC mix previews): at most 1.5 MB each
    ├── *.pdf, *.zip       generated downloads (a press kit): at most 1 MB and 3 MB
    ├── *.png, *.svg       generated graphics: logo, share images, avatars, icons, and per set
    │                      product shots, posters, menu cards, UI screens, identity boards, maps
    ├── sources.json       where each photo comes from (input to fetch-media)
    ├── credits.json       photo credits (written by fetch-media)
    ├── CREDITS.md         the same, for people
    └── generated.json     generated graphics (written by generate-graphics)
```

### Forms

Every set has a `contact` form, and some have more: Harbor Table's `catering-inquiry` (date, guests and a budget
per guest with a calculated estimate, routed by party size) and Northlight Studio's `project-brief` (services,
budget ranges, a file upload, and a partner review step for larger budgets). A form file is:

```jsonc
{
  "name": "Contact",
  "description": "…",
  "status": "published",          // optional; draft | published | closed (default published)
  "definition": { "layout": "single", "fields": [ … ], "endings": [ … ] },   // @loomwork-cms/forms FormDefinition
  "settings": { "spam": { "min_seconds": 3 }, "pipeline": { "steps": [ … ] } }
}
```

The key is the file name. Every sample form starts with a `statement` field saying the business is fictional and
nothing sent is ordered or booked. Notify steps list no addresses, so they go to the environment's
`settings.forms.notify_to` (or `FORMS_NOTIFY_TO`). Addresses in assign and review steps use `.example` domains.

### Shop catalogs (spec 057)

Every set has a small catalog in the "Commerce catalog" format (`tools/templates/commerce-schema.json`, a copy of
the API's template): a `product-categories` collection and a `products` collection whose `variants` repeater holds
the SKUs, options, prices (integer minor units, so `2100` is $21.00), currency and stock (`null` for untracked).

| Set | Catalog |
|-----|---------|
| Ember & Oak | the 12 coffees, each in 340 g or 1 kg (170 g or 340 g for the Gesha), whole bean or ground; plus brewing gear |
| Harbor Table | gift cards in fixed amounts and the cookbook |
| Relay | one-time add-on packs (plans stay on the pricing page) |
| Wayfarer Journal | printed guidebooks (paperback or PDF) and map prints |
| Northlight Studio | art prints in three sizes |
| Volta | a pre-order deposit for the Volta One in 4 colours × 3 frame sizes (each colour's variants show its render), plus accessories |

Ember & Oak's `products` collection predates the template and keeps its own `name`, `image` and `price` fields; the
commerce API reads `name` and `image` where a product has no `title` or `images`. Products use only existing media,
and each has its own lead image. The catalogs are for the demo checkout, which only ever runs in the providers' test
modes.

### Volta: generated product renders and motion sections

Everything Volta shows of its bike is drawn by code from one 3D model of an original design
(`tools/lib/volta-bike.mjs`: tubes, discs and paths, projected for any turntable angle) by
`tools/sets/volta.mjs`, run with `pnpm samples:graphics volta`:

- **Parallax hero layers:** `hero-sky.webp` (opaque), `hero-city.webp` and `hero-road.webp` (transparent), and
  `hero-bike-<colour>.webp` (transparent) for each colourway.
- **Exploded view:** `explode-<part>.webp`, one transparent layer per part (frame, battery, motor, drivetrain, rear
  and front wheel) on a shared 1400 × 960 canvas. `generated.json` records each layer's `canvas`, `explode` (how
  far it moves, in % of the canvas) and `anchor` (the part's centre, for its label); the `exploded_view` section
  in the content carries the same numbers.
- **Spin sequence:** `spin-01.webp` … `spin-36.webp`, 960 × 600, 10° apart (about 25 KB each), for the
  `image_sequence` scroll scrubber.
- **Colourways, close-ups and story renders:** `colour-<colour>.webp`, `detail-*.webp`, `story-sketch.webp`
  (pencil), `story-blueprint.webp` and `story-prototype.webp` (unpainted), plus the assist chart, the range map and
  the accessory illustrations.

The city and landscape photos are CC0 or public domain, in `media/sources.json` and `CREDITS.md`. The motion
sections (`parallax_hero`, `pinned_sequence`, `exploded_view`, `image_sequence`, `counters`, `story_band`,
`colour_switcher`, `feature_spotlight`) are component types on Volta's `home` and `landing-page`; the Next.js and
Astro starters render them, and any other starter renders them generically from their fields.

### Conventions in content files

| Write | Becomes in the package |
|-------|------------------------|
| `"media:beans.jpg"` (anywhere in a string, including HTML and Markdown) | `https://samples.loomwork.local/<slug>/beans.jpg`, the media file's package URL. On import the file is uploaded and every occurrence is rewritten to its new URL. |
| `"@page/<slug>"` in a page reference field | `/v2/pages/<page type>/<slug>/`, which the delivery API expands with `levels` |
| `"@<collection-key>/<id>"` in a collection reference field | the item's numeric `ref`, which the importer renumbers |

A **page** file:

```jsonc
{
  "page_type": "landing-page",
  "status": "published",                      // optional; draft | published | scheduled
  "published_at": "2026-09-01T09:00:00.000Z",  // optional; defaults to pack.json's default_published_at
  "title": "About us",
  "fields": { "headline": "…", "sections": [{ "type": "rich_text", "fields": { "body": "<p>…</p>" } }] },
  "seo": { "title": "…", "description": "…", "og_image": "media:og-about.png", "og_image_alt": "…", "schema_type": "AboutPage" },
  "locales": { "fr": { "title": "…", "fields": { "headline": "…" }, "seo": { "title": "…" } } }
}
```

Locale overrides are merged over the default locale (one level deep for `fields`
and `seo`), so untranslated values such as images and prices carry over.

Collections can have `repeater` fields (with nested `fields`), but not components.

A **collection items** file is a list of `{ "id", "status"?, "published_at"?, "fields", "seo", "locales"? }`.
The `id` is local to the sources and is only used by `@<collection>/<id>` references.

A **post** file:

```markdown
---
{
  "title": "Reading a roast curve",
  "author": "maren-holt",
  "categories": ["roasting"],
  "tags": ["roast-profiles"],
  "published_at": "2026-09-03T09:00:00.000Z",
  "summary": "…",
  "featured_image": "media:roaster.jpg",
  "featured_image_alt": "…",
  "seo": { "title": "…", "description": "…", "og_image": "media:roaster.jpg", "og_image_alt": "…", "schema_type": "BlogPosting" }
}
---
Markdown body: ## headings, **bold**, *italic*, [links](/x), lists, > quotes, and
![alt text](media:photo.jpg "Caption") on its own line for a figure. Lines starting
with < pass through as HTML. Fenced code blocks (```bash … ```) become <pre><code class="language-bash">.
```

### Origin keys

The build gives every media file, page, post and collection item an `origin_key` (spec 078): a hash of the set's
slug, the kind and the thing's own name (the file name, the slug, or `<collection>/<id>` from the items file), so
it is the same in every build. The importer knows by it what an earlier import of the set made. Without it, media
(whose addresses in a package are placeholders) and items of a collection with no `slug` field (Ember & Oak's
`reviews`) would be added again by every import. Renaming a media file or changing an item's `id` gives it a new
key, so the next import adds it as new and leaves the old one in place. `pnpm samples:test` fails when a key is
missing or repeated.

An environment that was filled from a package built before the keys existed has none of them: the first import
of a newer package there adds the media, and items without a `slug`, once more (pages, posts and items with a
`slug` are still matched by slug); later imports add nothing. Use `--mode replace` for that one import, on an environment you can wipe.

### Field values

| Field type | Value |
|------------|-------|
| `short_text` (max 255), `long_text`, `wysiwyg` (HTML) | string |
| `number`, `boolean` | number, `true`/`false` |
| `date` | ISO 8601 date or date-time |
| `dropdown` | one of the field's `options` (a list of strings) |
| `media` | `"media:<file>"`; a list when `multiple` |
| `reference` | `@page/…` or `@<collection>/…`; a list when `multiple` |
| `component` | an object of the component's fields (`schema.components[<field key>]`) |
| `component_picker` | a list of `{ "type": "<component>", "fields": { … } }` |
| `repeater` | a list of objects with the repeater's sub-`fields` |
| any field with `multiple: true` | a list of values |

Collections can't have `component` or `component_picker` fields; they can have `repeater` fields.

### The core schema

`tools/templates/core-schema.json` holds the page types `home`, `landing-page` and
`contact-page`, their section components (`rich_text`, `feature_grid`, `image_text`,
`gallery`, `stats`, `quote`, `cta_banner`, `faq_list`) and the `faqs` collection.
Every set includes them, so a starter kit can render the home, landing, contact and
FAQ pages of any set. A set can add fields, components and section types, and change
dropdown options and `seo` settings, but keeps every core field with the same key and
type. The tests check this.

### SEO

Every page, post and collection item version has an `seo` object (spec 039) with at
least `title` (up to 60 characters), `description` (50 to 160), `og_image`,
`og_image_alt` and `schema_type`, plus `answer` (40 to 60 words), `faq` and `howto`
where they fit. Every page type and collection has `schema.seo` with `url_pattern`,
`title_template`, `schema_type`, `json_ld_map`, `og_type` and `sitemap`. `pack.json`
holds the site settings (`site`) and `redirects`. The importer applies both: the site
settings are stored on the environment, and redirects are matched by their source path.

## Tools

| Command | What it does |
|---------|--------------|
| `pnpm samples:build [slug…] [--check] [--no-media]` | Validate and build packages into `samples/dist/` |
| `pnpm samples:test` | Build and validate every set (Node test runner) |
| `pnpm samples:load <slug\|file> --api … --key … [--mode merge\|skip_existing\|replace] [--dry-run]` | Import a package through `POST /v2/admin/import/` |
| `pnpm samples:index` | Write `samples/dist/index.json` (the gallery index) and preview images for the built packages |
| `pnpm samples:graphics [slug…]` | Regenerate logos, share images, avatars and icons from `brand.json` |
| `pnpm samples:av <slug> [--only video\|clips\|audio\|press]` | Regenerate a set's video, audio and downloads from `tools/sets/<slug>.av.mjs` (needs `ffmpeg` with libx264, libvpx-vp9 and AAC); run after `samples:graphics` |
| `pnpm samples:media <slug> [--force] [--only <file>,…]` | Download the photos in `sources.json` (an entry may set `"crop": "3:4"` and `crop_position` to keep the shape of the photo it replaces), fit them in 1600 px and 350 KB; rewrite the credits. `--only` fetches just those files and keeps the rest as they are, without lookups. Photo directories run by CMS projects are refused (`tools/lib/photo-sources.mjs`) |
| `pnpm media:metadata [<slug> \| www ...] [--check] [--force]` | (Re)stamp embedded metadata into every media file of the sample sets and `website/public/images` (spec 063); idempotent, `--check` only reports |
| `pnpm samples:audit [--write]` | Image coverage per item: lead images, galleries, duplicates and oversized files; `--write` updates [`MEDIA-AUDIT.md`](MEDIA-AUDIT.md) |
| `node samples/tools/find-photos.mjs "<query>" --sheet out.jpg` | Search Openverse for CC0 and public-domain photos (excluding photo directories run by CMS projects), with a contact sheet |

**Halcyon Hart's media is all generated by code** (`tools/sets/halcyon-hart.mjs`, `tools/sets/halcyon-hart.av.mjs`
and `tools/sets/halcyon-hart/`): the club scene (`scene.mjs`) is one SVG renderer for the hero loop (16 s at 24 fps,
120 BPM, seamless), the case-study clips, the gallery and the press photos; the six mix previews come from a small
synthesiser (`synth.mjs`, arrangements in `mixes.mjs`); the press kit PDF and ZIP are written by `tools/lib/pdf.mjs`
and `tools/lib/zip.mjs`. People appear only as featureless silhouettes, and there are no logos. Regenerate with
`pnpm samples:graphics halcyon-hart && pnpm samples:av halcyon-hart` (about four minutes).

The graphics and photo tools use `sharp`, which is already installed with the
Admin UI (Apache-2.0). Building and loading need nothing beyond Node 20.

### Embedded metadata (spec 063)

Every media file carries truthful IPTC/XMP metadata, written by `tools/lib/metadata.mjs` with
`exiftool-vendored` (a root dev dependency; ExifTool runs only at build time). `samples:media`, `samples:graphics`
and `samples:av` stamp what they write; `pnpm media:metadata` re-stamps everything from the manifests, and
`pnpm samples:test` fails when a file lacks its metadata or still has GPS data.

| Media | Creator | Credit line | Copyright | Licence |
|-------|---------|-------------|-----------|---------|
| Generated (`generated.json`): graphics, avatars, share images, screenshots, demo video, audio and PDFs | Loomwork | Loomwork (loomwork.link) | © 2026 Brent Ferree / Loomwork | CC0 1.0 (web statement and licensor: https://www.loomwork.link) |
| Photos (`credits.json`) | The photographer (never Loomwork; nothing when unknown) | `Photo: <creator> (<licence>), via <provider>` | Public domain statement | CC0 1.0 or Public Domain Mark, licensor URL = the source page |
| www (`website/public/images`) | Loomwork | Loomwork (loomwork.link) | © 2026 Brent Ferree / Loomwork | AGPL-3.0-only, like the website |

- Images (JPEG, PNG, WebP): XMP title, description (the alt text), creator, credit, rights, usage terms, web
  statement and licensor; JPEGs also get IPTC IIM. Every other tag is removed first (GPS and location, camera make,
  model and serial, owner names); the colour profile is kept.
- MP4 and M4A: title, comment, artist and copyright atoms. WebM: the same Matroska tags, written by FFmpeg
  (ExifTool cannot write WebM). PDF: info title, author and subject.
- SVG, GIF and ZIP files are left as they are.
- Descriptions are the alt text; fictional sets say in the usage terms that the business is fictional.

## Licensing

**The text and generated graphics in these sample sets are released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)** (public domain
dedication). Use them in demos, templates, tutorials and products, with no
attribution needed.

**Photos** are CC0 or in the public domain, found through
[Openverse](https://openverse.org), Wikimedia Commons and the Library of Congress (photos with no known
restrictions). Photos from photo directories run by CMS projects are not used: their credits would name another
CMS. The Wayfarer Journal maps
draw coastlines and borders from [Natural Earth](https://www.naturalearthdata.com)
(public domain), committed as `tools/data/wayfarer-geo.json`. Each set's
`media/CREDITS.md` and `media/credits.json` list the source, creator and license
of every photo. Attribution isn't required, but we credit the photographers anyway.

The sample content and the tools in `samples/tools/` are MIT licensed (`samples/LICENSE`); photos keep the licenses in their credits.
