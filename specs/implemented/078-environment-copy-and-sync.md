# Spec 078: Copy and sync between environments

Status: **built on branch `feat/078-environment-sync`, not deployed** (Brent, 19 December 2026: "proceed to build").
Sections 1 to 9 are the plan as it was agreed; section 10 says what was built and what was decided while building.
Written 19 December 2026 from an interview with
Brent. Every decision in section 5 was given or confirmed by Brent in the planning conversation that day.

## 1. What is asked

1. **Copy one piece of content** to another environment of the same tenant, with what it depends on: a page, a
   post, a product or other collection item, a media file, a form, a banner.
2. **Sync an environment** in any direction (Production to Staging, Staging to Production, Development to
   Staging, Development to Production), with a preview and control down to the single item, or "replace all".
3. **Know what it does to commerce and reporting**, and keep those true.

## 2. What exists (specs 050 and 064)

- **Packages** carry pages, posts, collection items (products included), media, forms, docs, redirects, site
  settings, and in a backup also history, notes, schedules, settings and integrations. An item exports with what
  it needs. Import has three modes (add and update, add only, replace) and a dry run.
- **Restore into a sibling environment** already holds back what belongs to one environment: the site address,
  payment provider keys, provider webhook secrets, orders, form submissions; webhooks arrive switched off.
- **Granular restore** picks items from a backup and shows each as not here, different or the same.

All of it goes through a file. There is no way to say "this page, to Staging" or "show me how Staging and
Production differ".

## 3. Gaps

| Gap | Why it matters |
|---|---|
| **A lasting identity across environments** | Confirmed in `transfer/import.service.ts`: from another environment a collection item is matched only by a `slug` field. One without (an FAQ, a team member) is **added again on every sync**. Media files are created anew. Pages and posts match by slug, so a rename in one environment makes a second copy in the other. |
| A live comparison of two environments | Today a comparison is between a file and an environment, and only for what the file holds. |
| "Copy to…" on an item and from a list | No file in between. |
| Banners and the theme as things to tick | They sit inside one site-settings block. |
| A record of the last sync per pair of environments | Without it "changed on both sides since" cannot be told from "changed on one". |

## 4. Design

### 4.1 Identity first

Every page, post, collection item, media file, form, banner, redirect and doc page gets an **origin key**: a
random id made when the thing is first created, kept for its life, carried in packages, and kept when it is
copied. Two things in two environments with the same origin key are the same thing. Matching becomes: origin key,
then the natural key (slug, or collection and `slug` field) for content that predates this.

- Migration: additive columns, backfilled with new ids. No data is changed or deleted.
- **Pairing what already exists.** Development, Staging and Production of a tenant today hold copies made by
  package, with no shared key. The first comparison of two environments pairs by natural key and content, shows
  what it paired and what it could not, and writes the keys only when a person confirms. After that, matching is
  exact.
- Collection item numbers stay per environment (orders, links and sites name them). References inside content
  are rewritten through the origin key, as packages rewrite `ref` today.

### 4.2 Compare

`POST /v2/admin/sync/compare/` in the **target** environment, naming the source. For each kind, each thing is one
of: only in the source, only in the target, different (with the names of the fields that differ), the same, or
**changed on both sides since the last sync**. Paged and filtered on the server. Nothing is written.

How the target reads the source: the Admin UI holds a key for every environment of the tenant, so it asks the
source's API for a comparison manifest (keys and content checksums, no content) and hands it to the target; for
a run it streams the source's package to the target. The API never holds another environment's key. With keys
alone, the same two calls work from a script.

### 4.3 Copy one item

"Copy to…" in every editor and on list rows. Pick the target, see the item and its dependencies each marked
new, different or the same, choose how it arrives (section 5, decision 2), confirm. Always a merge: nothing in
the target is deleted, and a changed item gets a new version.

### 4.4 Sync

A screen with source and target, a section per kind with counts, and a tree of tick boxes. Three ways to run:

- **Add and update** what is ticked (the default).
- **Also remove** ticked things that are only in the target (decision 1).
- **Replace all**: the target becomes a copy of the source for every kind selected.

Before a run: the preview, with every price change and every deletion listed; a typed confirmation and an
automatic safety backup when the target is Production or anything is deleted (as restore does). After: a report,
one audit entry in each environment, and one "content changed" signal to the target's site.

### 4.5 What never moves, in any direction

Orders, form submissions, analytics, the audit log, API keys, members and their roles, the visitor signing
secret, payment provider keys and their webhook secrets, the site's address. Outgoing webhooks arrive switched
off. These are the rules of spec 064 section 7.3, unchanged.

## 5. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Things only in the target | Listed, and removed only when ticked; "replace all" mirrors. A safety backup first |
| 2 | How content arrives in Production | Chosen at each run: as drafts (the default for Production) or with the source's status (the default elsewhere) |
| 3 | Product stock and prices | **Stock stays the target's. Prices, variants, text and images move.** A variant that is new in the target arrives with the source's stock |
| 4 | Who may run it | **Admins and Owners sync, and do anything that removes. An Editor of both environments may copy single items, also into Production, where they always arrive as drafts** |
| 5 | Changed on both sides since the last sync | Show both, side by side as in the "newer version" dialog, and choose per item. Nothing moves until chosen |
| 6 | Banners and the theme | Each banner, and the theme, is its own thing to tick |
| 7 | What sites and outside systems hear | One refresh at the end. No per-item webhooks, hooks or emails |
| 8 | Work in progress | **All of it travels:** a draft waiting over a live item, scheduled publishes, review notes and version history |

What decision 8 asks of the design:

- **Version history** is restored today only into the environment it came from. It will be copied by origin key,
  with version numbers kept where the target has none for that item and appended where it has.
- **A scheduled publish whose time has passed** is shown in the preview and does not run unless ticked.
- **Review notes** keep the names of the people in them. Nobody is emailed, and a person with no role in the
  target cannot be mentioned anew there.
- **An Editor's copy into Production (decision 4)** brings the item's draft and its notes, never a schedule: a
  schedule would publish it, and publishing in Production is not an Editor's copy to make. An Admin's sync
  brings schedules.

## 6. Commerce and reporting

- **Order lines keep the SKU, title and price as sold.** A sync cannot rewrite a past order or a sales report.
- **A SKU that has orders and would be renamed or removed** is called out in the preview: reports by product
  would lose the link, and an order in progress would lose its product.
- **Stock never moves into an existing variant** (decision 3). Low-stock reports stay true to the target.
- **Every price change into Production is listed** in the preview before it happens.
- **Tax and shipping settings** are settings: ticked separately, never part of "content".
- **Payment providers stay as they are in the target.** A sync never enables one or changes its mode.
- **Forms keep their submissions and statistics.** A form that is updated keeps its older published versions, so
  earlier submissions still point at the version they were sent on. Pipelines travel; a webhook step's secret
  does not.
- **Reports are per environment** and stay so. Each sync is one audit entry on each side: who, the direction, the
  counts, every choice made, and the safety backup's id.
- **Search engines and share cards:** generated cards are drawn again in the target; redirects travel only when
  ticked, since an old address in Staging means nothing in Production.

## 7. Risks to design for

- **A sync while someone is editing** an affected item in the target. Their next save answers 409 (spec 076), so
  nothing is lost; the preview should name items that have an editor present.
- **Scheduled publishes** (if decision 8 lets them travel): one whose time has passed must not fire on arrival.
- **Members-only items**: access tags travel; the visitor secret does not, so the target's site keeps working.
- **Two syncs at once** into one target: one at a time per target, as imports are.
- **Size**: a compare must not load content, only keys and checksums; a run streams.

## 8. Order of work

1. Origin keys, the migration, and pairing of what exists. Everything else stands on this.
2. Compare, through the API, with a test that a second sync of an unchanged environment changes nothing.
3. Copy one item with its dependencies.
4. The sync screen: preview, tick boxes, remove, replace all, conflicts, confirmation, safety backup.
5. Banners and the theme as separate things.
6. The gates of the 065 run: authorization matrix (every role, in source and in target, another tenant), a
   fresh-install proof that syncs Development to Staging to Production and back with orders and stock in play,
   and an independent review.

## 9. Still to answer

1. Undo: restore from the safety backup (as today), or a dedicated "undo the last sync"?
2. Should removal of a product that has open orders be refused outright, or allowed with the warning?
3. Between tenants: out of scope here (a package download). Confirm.

## 10. As built (19 December 2026)

Built in the order of section 8, on branch `feat/078-environment-sync`. Not deployed.

### 10.1 Shape

Each environment answers for itself with its own key; whoever holds both keys carries the answers across.

| Step | Where | Route |
|---|---|---|
| What is here: keys, checksums, names of parts | source | `GET /v2/admin/sync/manifest/` |
| How that compares with here | target | `POST /v2/admin/sync/compare/` |
| The chosen things, signed | source | `POST /v2/admin/sync/package/` |
| Preview (`dry_run`) or run | target | `POST /v2/admin/sync/run/` |
| The source's side of the record | source | `POST /v2/admin/sync/record/` |

The Admin UI does the same five calls from `POST /api/sync` (`compare`, `preview`, `run`), naming the person
to each environment with the role they hold there. Screens: Settings → Copy and sync, and Copy to… in the page,
post and collection item editors.

### 10.2 API coverage

Everything the feature does can be done with keys alone. `api/tests/db/sync.db.test.ts` (27 tests) and the
fresh-install proof `e2e/fresh-install/078-sync.mjs` drive each capability through the API only.

| Capability | API |
|---|---|
| Compare two environments | `manifest` then `compare` |
| Copy one item with what it refers to | `package` with one key and `have`, then `run` |
| Sync a selection | `package` with the keys, then `run` |
| Preview | `run` with `dry_run: true` |
| Arrive as drafts, or as in the source | `run` with `arrive` |
| Remove what is only in the target | `run` with `remove` and the source's `manifest` |
| Replace all | `run` with `replace_all` and the source's `manifest` |
| Choose per item for what changed in the target | `run` with `resolutions` |
| Bring a schedule whose time has passed | `run` with `run_past_schedules` |
| Banners and the theme, one by one | keys `banner:<id>` and `theme` |
| The last-sync record, both sides | written by `run`; `record` for the source |
| Pair what existed in both before | automatic in `compare` (by name, then identical content); made permanent by `run` |

### 10.3 Decisions made while building (agent)

Brent was away; these go beyond the decisions of section 5. Each can be changed.

1. **A package is signed by the installation** and good for 24 hours. Without this, someone holding only the
   target's key could hand it review notes "written by" anyone, or history that never was. It also makes
   "Editor of both environments" a rule the API holds, not only the Admin UI.
2. **Files are not carried in the package.** The target reads a file from the source's storage itself, only when
   the database says the file belongs to an environment of the same tenant. Large syncs stay small on the wire.
3. **`confirm` (the target's slug) is required by the API for every real run**, not only into Production: the
   API does not know which environment is Production. The Admin UI asks for the typed name into Production and
   whenever something is removed.
4. **Version history comes with a thing the first time it is copied.** Later syncs add the arriving version to
   the target's own history. Weaving older published versions of the source into a live item's history could
   change which version is live.
5. **Arriving as a draft brings the source's published text** (its draft where it was never published). A newer
   unpublished draft in the source stays there; the report counts them. There is one draft slot, and what
   people review in Production should be what was approved upstream.
6. ~~A product with a paid, unfulfilled order is not removed.~~ **Changed by Brent (19 December 2026): warn,
   do not refuse.** It is removed; the preview and the report name it and its variants
   (`commerce.removed_with_orders`); the order keeps what it was placed with.
7. **Forms, page types, collections and authors are never removed by a sync**, also not by Replace all. A form
   takes its submissions with it; a type takes its content.
8. **A type, collection or author that exists in the target changes only when it is ticked**, and never by an
   Editor's copy. An Editor's copy is refused when the target lacks the type.
9. **Review notes got an identity of their own** (`originKey`). Environments share one database, so a note's id
   cannot be reused in another environment; without this a note would be copied again on every sync.
10. **A note's version number is not carried**: version numbers are each environment's own.
11. **One sync at a time into an environment** (`409 SYNC_IN_PROGRESS`), by an advisory lock in the import's
    transaction and a mark that changes with every run.
12. **Provisioning now tells the API each environment's tenant.** Before, the API learned it from the first
    signed request of the Admin UI, so two keys alone were refused on a fresh install. On an installation that
    was provisioned earlier, opening Settings → Copy and sync teaches both environments, or
    `pnpm --filter admin provision:backfill` teaches all of them at once.
13. **Undo** (question 1 of section 9) is the safety backup, as for restores. No dedicated "undo the last sync".
14. **Between tenants** (question 3) stays out: `422 NOT_A_SIBLING`, and the docs point to export and import.

### 10.4 Known limits

- The preview does not say whether someone has an affected item open in the target. Their next save answers
  `409 STALE_DRAFT` (spec 076), so nothing is lost, but they are not warned beforehand.
- A manifest is built from a full read of the environment (as the backup browser does). Fine for tens of
  thousands of things; a very large environment would want it cached or paged.
- Documentation workspaces travel with their pages; a workspace or version that is only in the target is not
  offered for removal.
- Redirects are matched by their "from" address; a redirect that changed its "from" is a removal and an addition.
- The safety backup made before a run holds content, not media files (files are never deleted by a sync;
  removed media rows go to the trash).

### 10.5 Independent review (a separate agent, before the final commit)

It read the whole branch and found no way to reach another tenant's content. What it found, and what was done:

| # | Finding | Done |
|---|---|---|
| H1 | The import matched by name where the comparison had not: a new page could land on a live page with the same address and another type, unpublish it and replace its history; an item could be taken for one that once had the same slug | A sync matches by key or shown pairing only (`exact`). Pages pair by address alone. A name in use stops the run (`409 NAME_TAKEN`). "New here" is decided from the target, not from the comparison |
| H2 | A draft that had been published since was carried as "the draft": after "arrive as draft, then publish" the item showed as changed in the target for good, and syncing down put old text on top | Exports drop such a draft (found by the fresh-install proof at the same time). Test: sync as draft, publish, expect "same" |
| H3 | Schedules: a finished or cancelled schedule in the target made the run fail; a schedule that had already started arrived pending and would publish at once; recurring ones arrived dead | What arrives takes the place of any schedule the item has; anything whose first moment has passed needs ticking; recurring ones arrive with the source's next run |
| M1 | "Arrives as a draft" still renamed, retyped, moved and re-authored existing things at once | In draft mode those stay as they are in the target; the report says how many ticked non-content things take effect at once |
| M2 | References could point at the wrong item when the item was paired by name, or when the field was new in the source's type | References resolve through pairings; the source's schemas are used to find reference fields |
| M3 | A package relabelled as version 1 skipped the checksum; an unsigned manifest could hide a thing | Version 2 and a verified manifest are required; the manifest must agree with the signed entries (`409 SOURCE_CHANGED`) |
| M4 | With three environments, the key of a paired thing flipped with each source | A key a sync already goes by is kept; the pairing is used instead |
| M5 | A known file's credits and licence never updated | They follow the source in an Admin's sync |
| M6 | Replace all removed files still used by things a sync does not touch | A file anything still shows is kept and reported. (Replace all still covers every kind: see below) |
| M7 | No one-at-a-time guard; stock decided from a snapshot | `409 SYNC_IN_PROGRESS`; stock is read again inside the transaction |
| M8 | No "content changed" signal after a run | Not built: see open question 4 |
| low | A preview read every file; notes and schedules of unchanged content did not travel; an Editor's copy could create a documentation workspace; the copy dialog previewed "draft" and could run "keep"; no baseline when a key was not taken | All fixed |

Left as they are, knowingly:

- **Migrations** add a column with a generated default and a unique index to six tables in one transaction:
  each table is rewritten under a lock. Seconds on the databases this runs on today. A very large installation
  should run it in a quiet hour.
- A failed run can leave copied files in storage with no row pointing at them (files are written before the
  transaction, as imports do). They are not reachable from content.
- An editor's save in the target between the comparison and the write is not seen as a conflict; their version
  stays in the history.
- A manifest reads the whole environment (see 10.4).
- A file's bytes are not replaced once the target has the file; a trashed file in the target that holds the
  source's key makes the new copy a file of its own.

## 11. Still to answer (after building)

1. Undo: the safety backup is the answer today (decision 13). Enough?
2. A product with a paid, unfulfilled order is refused removal (decision 6). Agreed?
3. Between tenants stays out (decision 14). Agreed?
4. **The one refresh at the end (decision 7).** No webhook event exists for "an environment changed", and
   imports send none either, so a sync sends none: share cards are redrawn and feeds refreshed, and the docs
   tell people to rebuild or revalidate their site after a sync. A new webhook event (`environment.synced`)
   would be a contract addition across the API, the Admin UI and the docs, and sites would have to subscribe
   to it. Wanted?
5. Replace all covers every kind at once. The plan said "for every kind selected"; the screen has no per-kind
   Replace. Wanted?

### 11.1 Answers (Brent, 19 December 2026)

1. Merge, push and publish: yes.
2. **A sync fires a webhook:** one event, `environment.synced`, per run that changed something, with the
   source, how it arrived, counts and the kinds that changed; never content. Added to the webhook events in
   the API, the Admin UI's webhook form and the docs (a contract addition; migration
   `20270107030000_environment_synced_event`).
3. **Replace per kind:** `replace: ["page", ...]` in the API; a Replace box beside each kind on the screen.
   Replace all stays as every kind at once.
4. **Warn on unfulfilled orders:** the product is removed; the preview warns first (decision 6 above).
