# 070: Generated share cards

Status: implemented. Item 5 of [065](../065-handoff-workflow-security-content.md).

## Problem

A link shared on a social network or in a chat shows an image. An item with no image of its own falls back to the
site's `default_og_image`, so every such link looks the same, and a site with no default shows nothing. Spec 038
planned generated images. This spec draws them.

## What is drawn

A 1200×630 PNG per **item and locale**, for every page, post and collection item that

- is published, and has a published version in that locale;
- is indexable (neither the item nor the site is `noindex`);
- has a URL (its type has a `url_pattern`): an item with no page has nothing to share;
- has **no share image of its own**: no `og_image`, no image field named by its type, no featured image (the
  order `resolveSeo` already uses; the site's `default_og_image` is not the item's own).

The card shows, styled from the site theme (spec 060):

| Part | From |
|---|---|
| Title | the item's `og_title`, else its title (without the site's title template: the site name is on the card already) |
| Description | the resolved share description, at most three lines |
| Site name and host | `site.name`, host of `site.base_url` |
| Logo | `site.organization.logo`, when it is a PNG, JPEG, WebP, AVIF or GIF of at most 2 MB |
| Colours | theme `background`, `text`, `muted`, `primary` (the dark set when `mode` is `dark`) |
| Fonts | theme `fonts.heading` for the title, `fonts.body` for the rest; Inter when unset |

Rules:

- **Long titles** shrink in three steps (68, 56, 46 px) and are then cut at a word with an ellipsis, at most four
  lines. Descriptions are cut at three lines.
- **No description**: the title block is centred vertically; nothing is left blank.
- **Missing or unusable logo** (none set, SVG, too large, cannot be fetched or decoded): the card is drawn without
  it. A logo is never a reason for no card.
- **Contrast.** Title against background must reach 4.5:1 (WCAG AA). When the theme's pair does not, the title is
  drawn black or white, whichever contrasts more. The same for the smaller text against `muted`, falling back to
  the title colour.
- **Scripts.** Latin (with extensions), Greek, Cyrillic, Vietnamese, Arabic and Hebrew letters, and emoji
  (drawn in one colour). Right-to-left text is shaped and ordered by the text engine, and a card whose title
  starts right-to-left is mirrored (text block right-aligned). **A title, description or site name with a
  character none of the fallback fonts has (Chinese, Japanese, Korean, Thai, Devanagari and so on, and symbols
  the font subsets leave out, such as arrows, stars and subscripts) gets no card**: the row is kept as `skipped`
  with reason `unsupported_characters`, and the item keeps today's fallback. Drawing boxes for missing letters
  would be worse than the default image.
- **Nothing to see.** A title of spaces or invisible characters alone (a pasted zero-width space) counts as no
  title: the site name is drawn in its place, and with no site name either the row is `skipped`, `no_text`.
- **A card that cannot be drawn** for any other reason is `skipped`, `draw_failed`, and does not stop the others.
  It is tried again when its inputs change or on a forced redraw.

**Decision (Brent, 19 December):** ship fonts for Arabic, Hebrew and emoji; no CJK fonts.

**Decision (agent):** what the fonts cover is read from the character maps of the four fallback fonts (Inter,
Noto Sans Arabic, Noto Sans Hebrew, Noto Emoji) once per process (`modules/share-cards/scripts.ts`). The first
build used a hand-written table of Unicode blocks; the independent review showed it claimed about 3,000
characters the font subsets do not have. The theme's own heading font is not counted, so the answer does not
change with the theme.

**Decision (agent):** SVG logos are not drawn. An SVG is a program for the renderer; refusing it is cheaper than
proving a sanitiser. The seven sample sites use PNG logos.

**Decision (agent):** cards have no text template of their own (the handoff's table says item 5 "uses 1's
resolver for text"). Their text is the resolved SEO text, which item 7 makes variable-aware; a second template
language for one image would be more to learn and nothing gained.

## Never during a read

`open_graph.image` (and `twitter.image`, and JSON-LD `image`) carry a card's URL **only once the row is `ready`**.
The read path does one indexed query for the cards of the items in the response and draws nothing. Order of
precedence: own image, then the card, then `default_og_image`. `open_graph.image_alt` for a card is the title.
An item that is `noindex` never gets the card URL, even when an old row still exists.

## When cards are redrawn

One BullMQ queue, `share-cards`, one job kind, **reconcile**: for an organization (or one item of it), work out
which cards should exist and with which inputs, draw the missing and changed ones, delete the ones that should no
longer exist.

- Each wanted card has an **input hash**: SHA-256 over a template version and every input in the table above
  (plus kind, item id and locale). A row whose hash matches is left alone, so reconciling is idempotent and
  cheap when nothing changed.
- **Triggers** (each only asks for a reconcile; none draws):
  - any content change that emits a content event (create, update, publish, unpublish, delete, by route, by id,
    in bulk), a scheduled publish or unpublish, and the async write worker;
  - saving site settings (name, base URL, logo, theme, `noindex`: any save asks; the hash decides);
  - creating, changing or deleting a page type or a collection (its `seo` block decides the URL, the image
    field and the description field);
  - a finished import or restore;
  - restoring a version as published; installing the product catalog; provisioning's site defaults;
  - `POST /v2/admin/seo/share-cards/redraw/`.
- **Batching.** A request is a job with id `<organization>:<ten-second window>` and a delay to the end of the
  window. BullMQ ignores a second add with the same id, so a storm of saves makes one job per organization per
  ten seconds. A change that lands while a job runs falls in a later window and gets its own job.
- **Forced redraw** (`force: true`, from the redraw route) ignores the stored hash, for a logo replaced at the
  same URL. The inputs, and so the hash, are the same; the file gets a revision in its name
  (`<hash>-<revision>.png`) so that its URL is new and no cache serves the picture it replaces. A forced run has
  no limit on the cards it draws.
- **The job re-checks ownership.** A job for one item loads it with `organizationId` from the payload in the
  `where`; an item of another organization is refused (`ORGANIZATION_MISMATCH`, recorded, not retried). The
  whole-organization walk only ever selects by `organizationId`.
- Without a queue (`SHARE_CARDS=inline`, or no `REDIS_URL` outside production) the reconcile runs in the API
  process after the response is sent. `SHARE_CARDS=off` switches cards off: nothing is drawn, existing rows are
  still served.

**Decision (agent):** content changes ask for a reconcile of the whole organization, not of the one item. The
write paths do not all know the item's id (an async create has none yet), and one rule for every trigger is
easier to keep right than a dozen call sites. The walk loads the published items the way the sitemap routes
already do on every request (`collectEntries`), and a card whose hash matches costs no drawing.

## Storage

- Files: `<organizationId>/share-cards/<first 32 hex of the hash>.png` in the environment's media storage,
  `image/png`. The name changes when an input changes, so caches never show an old card.
- Rows: `ShareCard` (`organizationId`, `kind`, `resourceId`, `locale`, `status` `ready`|`skipped`, `reason`,
  `inputHash`, `url`, `storageKey`, timestamps; unique on organization, kind, item and locale).
- A redraw writes the new file, updates the row, then deletes the old file. A card that should no longer exist
  loses its row first, then its file. A file is deleted only when no row points at it, asked of the database at
  that moment. A failed delete is logged and left: the file is unreferenced.
- Cards are not media library entries and do not count as uploads.
- **Export, import, backup:** cards are derived data. They are not in packages or backups. An import or restore
  asks for a reconcile at its end. Deleting an organization deletes the rows (cascade). Its card files stay
  in storage with its media files: nothing in the API deletes an organization's storage prefix today.

Migration `20270101000000_share_cards`: one new table. Nothing existing changes.

## Rendering

- `sharp` (Apache-2.0; its prebuilt libvips is already an exception) composes the card. libvips lays out text
  with Pango, HarfBuzz and FriBidi, which shape Arabic, order right-to-left runs and fall back between fonts.
- Fonts come from `@fontsource/*` packages in the API: the sixteen theme families (already excepted) and three
  new ones, **Noto Sans Arabic, Noto Sans Hebrew and Noto Emoji** (OFL-1.1, three new entries in
  `scripts/license-exceptions.json`, approved above).
- The packages ship WOFF files, which the image library's font loader does not read. On first use the API unpacks
  the weights it needs (400 and 700) to plain font files in a private temporary folder (WOFF 1 is the same font
  tables, each zlib-compressed; `modules/share-cards/woff.ts`), writes a fontconfig file naming only that folder,
  and points `FONTCONFIG_FILE` at it before the image library loads. No system font is used on Linux.
- Text is measured by laying it out with the engine that draws it. Lines are counted from the height of the laid
  out block against a sample line in the same script, so a line that mixes scripts or emoji can be counted one
  off; the cost is a title one size smaller than it needed to be, never text outside the card.
- The site name and the host each take one line of the footer: the name is cut to its room, the host is left out
  when it does not fit.

**Decision (agent):** on macOS the image library uses the system's text engine and may pick system fonts for
fallback. Production images are Linux; the fresh-install proof checks rendering there. Unit tests assert what is
decided in code (text, sizes, colours, script support, hash), not pixels.

## API coverage

Everything is reachable with a key.

| Capability | Route | Key |
|---|---|---|
| See an item's card | `GET /v2/pages/…`, `/v2/posts/…`, `/v2/content/…` `seo.open_graph.image` | read |
| List cards and their state | `GET /v2/admin/seo/share-cards/` (`status`, `type`, `page`, `page_size`) | write |
| Cards of one item | `GET /v2/admin/seo/share-cards/:type/:id/` | write |
| Regenerate one item | `POST /v2/admin/seo/share-cards/redraw/` `{ "type": "page", "id": "…" }` | write |
| Redraw all | `POST /v2/admin/seo/share-cards/redraw/` `{ "all": true }` | write, Admin or Owner in the Admin UI |

`type` is `page`, `post` or `collection_item`; `id` is the item's id (from `GET /v2/admin/content-items/`).
Redraw answers `202` with `{ "data": { "queued": true, "mode": "queue" | "inline", "scope": "all" | { type, id } } }`,
`409 SHARE_CARDS_OFF` when switched off, `503 QUEUE_UNAVAILABLE` when the queue does not answer within three
seconds, `404` for an item that is not this organization's, `422` for a bad body. Reads never return another
organization's rows.

The item route answers per locale: `ready` (drawn from what the item says now), `pending` (to be drawn; an older
card may still be served and is returned as `url`), `skipped` (`unsupported_characters`) or `none` with the reason
(`noindex`, `no_url`, `has_image`); `published: false` and no locales for a draft. `skipped` reasons:
`unsupported_characters`, `no_text`, `draw_failed`.

The roles in the table below are checked **in the API** from the signed identity the Admin UI's proxy sends
(spec 051), so they hold for any client that acts for a person. A bare write key acts as Admin.

Audit: `seo.share_cards.redraw_requested` (route map); the job records one `seo.share_cards.reconciled` system
event per run that drew or removed anything, with counts only.

MCP: `share_cards_list` and `share_cards_redraw` tools; the guide says cards appear some seconds after a publish.

## Admin UI

- **SEO settings:** a "Share cards" section: counts (ready, skipped), the newest card as a sample, and **Redraw
  all** (Admin and Owner; confirms first).
- **An item's SEO panel:** when the item has no image of its own, the card per locale (or why there is none:
  not published, noindex, unsupported script, not drawn yet) and **Regenerate** (Editor and above).

## Authorization

| Who | List / item | Regenerate item | Redraw all |
|---|---|---|---|
| No key, bad key | 401 | 401 | 401 |
| Read key | 403 | 403 | 403 |
| Write key | 200 | 202 | 202 |
| Key of another organization | own rows only; 404 for the item | 404 | acts on its own organization only |
| Someone with no role in the environment | 401 (never reaches the API) | 401 | 401 |
| An identity signed for another environment | 403 | 403 | 403 |
| Admin UI Viewer, the demo visitor | 200 | 403 | 403 |
| Admin UI Editor | 200 | 202 | 403 |
| Admin UI Admin, Owner, super admin | 200 | 202 | 202 |

## Limits and edges

- Title and description are cut before layout at 300 and 600 characters. Control characters are removed. Text
  is escaped for the layout engine's markup.
- A logo is fetched through the outbound guard (spec 058) unless it is a file in this environment's media
  library, which is read from storage directly. 5 s, 2 MB, no redirects.
- A run draws at most 500 cards, then asks for another run.
- Without a queue, requests for one organization made while a run is going make one more run afterwards, not one
  each.
- Drawing failures (storage down) fail the job, which BullMQ retries three times; rows are only written after
  the file is stored.
- Two runs for one organization at once (two worker replicas) leave one row per item and locale, and never a row
  pointing at a deleted file. The loser of such a race can leave one file that no row names.
- Job ids use the clock of the process that asks. Two API replicas whose clocks differ by seconds can drop one
  request into a window whose job has run; the next change to the environment picks it up.
- **Scale.** A content change walks the environment's published items once per ten-second window (as each
  sitemap request already does). One item's routes and jobs load that item alone.

## Tests

- Unit: script ranges; contrast; hash stability and sensitivity; plan (sizes, direction, alignment, no
  description, no logo); WOFF unpacking; drawing returns a 1200×630 PNG for long, emoji, Arabic and Hebrew text;
  request window ids; `resolveSeo` precedence and noindex.
- DB: reconcile draws, skips (draft, noindex, own image, unsupported script), is idempotent, redraws on title
  and site change, removes on unpublish and delete, one card per locale, force, organization mismatch, a storm
  of requests is one job, routes with the authorization matrix, export leaves cards out.
- Admin: route role matrix, the two components.
- Fresh install (`e2e/fresh-install/070-share-cards.mjs`), by API key alone, on Linux containers.

## Found by the checks, and fixed here

- **A fresh install has no media container until the first upload**, so the worker could not store the first
  card (fresh-install proof). The reconcile makes the storage ready first.
- **The Admin UI's content security policy refused images from local media storage on a port other than 80**
  (browser test: the card was drawn and its `<img>` stayed empty). `img-src` now allows any port of the known
  media hosts for plain http. **Decision (agent):** this widens the policy only for hosts it already named, and
  only for http, which is local development; https images were and are allowed from anywhere.
- **Development and Staging are `noindex` by default, so they draw no cards.** Kept: it follows from "no card for
  noindex". The docs say so.

## Independent review

A separate agent that did not write the code reviewed the whole change before the commit. It found no way across
organizations and no gap in the role checks. Everything below was fixed, with a test, before committing.

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | A title of invisible characters alone (a zero-width space) made the text engine throw, which stopped every card of the environment and filled the dead letter queue | Such text counts as empty; `no_text` when there is no site name either; any one card that fails is `draw_failed` and the run goes on |
| 2 | High | The table of supported characters claimed about 3,000 the font subsets lack (arrows, stars, subscripts, check marks), which would be drawn as boxes on Linux | Coverage is read from the fonts' character maps |
| 3 | Medium | "Redraw all" only forced the first 500 cards | A forced run has no limit |
| 4 | Medium | Restoring a version as published, installing the product catalog and provisioning's site defaults did not ask for cards | They do |
| 5 | Medium | A forced redraw kept the file name, so caches kept the old picture | A revision in the name |
| 6 | Medium | One item's route and job loaded the whole environment | They load the item |
| 7 | Medium | The product catalog's `seo` block and the SEO audit did not know about cards (the audit said "no sharing image") | Both do |
| 8 | Low | A title whose first word is too long was drawn as "…" | Cut inside the word |
| 9 | Low | A long host wrapped up into the card's text; a long site name beside a logo vanished | One line each: the name is cut, the host left out |
| 10 | Low | Without a queue, a forced request could be lost, or widen from one item to the whole environment | Waiting requests keep their scope and force |
| 11 | Low | The logo was decoded once per card; an SVG reached the decoder's header check | Decoded once per run; the first bytes decide, before any decoder |
| 12 | Low | The fonts folder was never removed; one failure to prepare fonts lasted until restart | Removed at exit; tried again |
| 13 | Low | Admin UI: a late answer could show one item's card on another; "in use within a minute" where nothing would be drawn | Timer cleared; wording |
| 14 | Low | Tests: an "unpublish" test that deleted; a concurrency test that proved little; no test for several of the above | Rewritten and added |
| 15 | Low | The spec and docs promised exact wrapping, that files go with an organization, and exact script support | Corrected above |

Left as they are, and said above under "Limits and edges": a file can be left unreferenced when two workers race;
clocks that differ between API replicas; the whole-environment walk on a content change.
