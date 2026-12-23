---
title: Copy and sync between environments
description: Bring one page, or everything that changed, from one environment of a tenant to another. Compare first, choose what moves, preview it, then run.
updated: 2026-12-19
---

A tenant has environments: usually Development, Staging and Production. Each holds its own content, files and keys. Copy and sync moves content between them: one page into Production, everything that changed from Development to Staging, or last night's Production back down to Staging to test against.

It works between environments of **the same tenant on the same installation**. For anything else (another tenant, another server), [export a package and import it](/docs/backups/).

## What moves and what never does

| Moves | Never moves |
|---|---|
| Pages, blog posts, collection items (products included), documentation pages | Orders |
| Media, with their files | Form submissions |
| Forms, page types, collections, components, authors, redirects | Analytics and the audit log |
| Each banner, and the theme, one by one | API keys, members, signing secrets, payment provider settings |
| Drafts, version history, review notes, schedules | The site address |

**Stock never moves.** A product's price, variants, text and images do; the stock in the target stays what it is. A variant that is new in the target arrives with the source's stock.

No webhook, hook or email is fired for each thing that arrives. Instead a run that changed something sends **one** webhook event, `environment.synced`, with where it came from, how it arrived, the counts and the kinds that changed. Subscribe your site's rebuild or revalidation to it. Share cards are drawn again and feeds are refreshed.

## Copy one thing

In the editor of a page, a post or a collection item, **Copy to…** copies what is saved to another environment, with the files it shows and anything it refers to that the other environment does not have yet.

- An **Editor** of both environments can do this. The copy always arrives as a **draft**, also when it is published where it comes from, and never brings a schedule. Someone there publishes it.
- An **Admin** of both may choose to have it arrive as it is, published.
- Into Production you type the environment's name first.

The page type or collection must already exist in the target. An Editor's copy never adds or changes a type; an Admin syncs that first.

## Compare and sync

**Settings → Copy and sync** (Admins and Owners). Choose *From* and *To*, then **Compare**. Every thing is listed with how it stands:

| It says | It means |
|---|---|
| Not in *target* yet | Only the source has it |
| Only in *target* | Only the target has it |
| Changed in *source* | Changed there since the last sync; the target has not |
| Changed in *target* | Changed here since the last sync; bringing the source's text would put the older text back |
| Changed in both | Both changed since the last sync. You choose, for each one |
| Waiting in *target* as a draft | It was brought as a draft and nobody has published it yet |
| Different | They differ, and the two were never synced, so nobody can say which is newer |
| Same | Nothing to do |

For things that differ, the names of the fields that differ are shown. Values are not: open the item to read it.

Then choose:

- **Bring**: ticked already for what is new or changed in the source.
- **Remove**: for things that are only in the target. Never ticked for you. Nothing is removed unless you tick it.
- For things changed in the target or in both: **Keep the target's** (the default) or **Use the source's**.
- **How it arrives**: *as drafts to review* (what is live stays live until someone publishes; the default into Production) or *as it is in the source* (the default elsewhere).
- **Replace** beside a kind (pages, posts, collection items, media, redirects, banners): make that kind in the target a mirror of the source. Everything of it is brought, and what of it is only in the target is removed. Other kinds are not touched.
- **Replace all**: the same for every kind at once. Forms, page types, collections and components are never removed by a sync.

**Preview** changes nothing and shows what a run would do: how many things are added, updated and removed; every price that changes, old and new; new variants and the stock they arrive with; products that have orders in the target; schedules whose time has already passed (they are left behind unless you tick them, because they would run at once). **Run** is available after a preview. Into Production, or when anything is removed, you type the target's name.

### What a run does to keep you safe

- A **backup of the target** is made first. It is listed with the environment's backups for 30 days.
- A removed page, post, item or file goes to the trash, not away. A removed redirect is gone.
- A file is **not removed** while anything in the target still shows it. The report says so.
- A product that a paid, unfulfilled order still holds **can** be removed, but the preview warns you and names it first. The order keeps the name and price it was placed with and can still be fulfilled.
- A form is never removed: its submissions would go with it.
- Each run is one entry in the audit log of each environment, with who ran it and the counts. No content.

### Schedules

A schedule follows its content. One whose time has already come (a publish date in the past, even with an unpublish date still ahead) would act the moment it arrived, so it is left behind and listed in the preview; tick it there to bring it anyway. A recurring schedule arrives as it stands in the source.

### The first time

Two environments that were filled separately (by an import, or by hand) do not know that "About" here and "About" there are the same page. The comparison pairs them **by name**: a page's type and slug, a post's slug, an item's `slug` field, a file's name and size. Collection items without a slug are paired when exactly one on each side has identical content. A page is paired by its address alone, whatever its type. The row says "matched by name". Running the sync makes the pairing permanent, so a later rename on one side is a rename, not a new page.

Things are never matched by name behind your back. If something new would land on an address that another page or post in the target already uses (also one in its trash), the run stops with `409 NAME_TAKEN` and names it.

### Version history

History comes with a thing the first time it is copied. After that the target keeps its own history, and gains a version for each time something arrived. Older versions from the source are not woven into it: that could change which version is live.

### Arriving as a draft

Only the text waits. For something that is already in the target, its address, type, place in the documentation, who may read it, and a post's author, categories and tags stay as they are there until you sync "as it is in the source". Forms, redirects, banners, the theme, page types, collections and components have no draft: when you tick them they take effect at once, and the preview says how many.

### Page types, collections and components

A type that you sync changes the target as if you had changed it there, live content included: renamed fields take their values with them, also on pages that are only in the target, and removed fields are [retired](/docs/content-modeling/#changing-a-type-that-has-content) and can be restored. The preview names each one. Several renames in a row, and two fields that swapped keys, arrive as one step, and a rename you already made by hand in both environments isn't made twice. Sites that read the target's old keys have to change at the same time.

A component is its own row: changing one doesn't mark the page types that show it as changed. If you sync a page type without a component of it that differs, the target's component stays, and the preview says so.

What arrives is the source's **published** text (its draft, if it was never published). A newer unpublished draft in the source stays there until it is published; the report says how many there were.

## With the API

Everything above is five calls. Each environment answers for itself, with its own write key; a script that holds both keys carries the answers across.

```bash
SRC="Authorization: Bearer $STAGING_WRITE_KEY"
DST="Authorization: Bearer $PRODUCTION_WRITE_KEY"

# 1. What the source holds: keys and checksums, no content
curl -s -H "$SRC" $API/v2/admin/sync/manifest/ | jq .data > manifest.json

# 2. How that compares with the target
jq '{manifest: .}' manifest.json \
  | curl -s -H "$DST" -H 'Content-Type: application/json' -d @- $API/v2/admin/sync/compare/ | jq .data > compared.json

# 3. The chosen things, from the source. `have` is what the target already has
jq '{items: [.things[] | select(.state == "source_changed" or .state == "only_source") | .key],
     have:  [.things[] | select(.state != "only_source") | .key]}' compared.json \
  | curl -s -H "$SRC" -H 'Content-Type: application/json' -d @- $API/v2/admin/sync/package/ | jq .data > package.json

# 4. Preview, then run, in the target
jq '. + {dry_run: true}' package.json \
  | curl -s -H "$DST" -H 'Content-Type: application/json' -d @- $API/v2/admin/sync/run/ | jq .data
jq --arg slug "$(jq -r .target.slug compared.json)" '. + {confirm: $slug, arrive: "draft"}' package.json \
  | curl -s -H "$DST" -H 'Content-Type: application/json' -d @- $API/v2/admin/sync/run/ | jq .data > report.json

# 5. The source's side of the record
jq .record report.json | curl -s -H "$SRC" -H 'Content-Type: application/json' -d @- $API/v2/admin/sync/record/
```

| Route | In | Does |
|---|---|---|
| `GET /v2/admin/sync/manifest/` | either | Everything the environment holds: a key that is the same in every environment a thing was copied to, a checksum that is the same when the content is, and names of parts. No values, no file addresses. |
| `POST /v2/admin/sync/compare/` | target | The state of each thing, and the names of the parts that differ. Changes nothing. |
| `POST /v2/admin/sync/package/` | source | The chosen things, with what they refer to that the target lacks, their history, schedules and review notes. Signed by the installation and good for 24 hours. Files are named, not included. |
| `POST /v2/admin/sync/run/` | target | `dry_run: true` to preview. Otherwise `confirm` with the target's slug. Options: `arrive` (`draft` default, or `keep`), `remove` (keys only in the target), `replace` (kinds to mirror: `page`, `post`, `item`, `media`, `redirect`, `banner`), `replace_all` (all of them), `resolutions` (`{key: "source" \| "target"}`), `run_past_schedules`, `safety_backup`. `remove`, `replace` and `replace_all` need the source's whole `manifest`. A run may bring nothing and only remove. |
| `POST /v2/admin/sync/record/` | source | Keeps the source's side: checksums for the next comparison, and its audit entry. |

A run answers `409 SOURCE_CHANGED` when the source changed between the manifest and the package (compare again). A run answers `409 SYNC_CONFLICTS` with the list when something in the package was changed in the target since the last sync and has no entry in `resolutions`. A package that was changed after the source made it, or is older than 24 hours, is refused with `422 PACKAGE_NOT_FROM_SOURCE`. Environments of different tenants answer `422 NOT_A_SIBLING`.

One sync at a time runs into an environment: a second one answers `409 SYNC_IN_PROGRESS` and asks you to compare again.

A bare write key is an Admin of its environment. When a person is named (the Admin UI does this), the role they hold in *that* environment decides: an Editor may ask for and run a package of exactly one page, post or collection item, arriving as a draft.

The checksums leave out what belongs to an environment: a file's address, the number an environment gives a collection item, a product's stock, version numbers and dates. The same content has the same checksum everywhere.

## Installations set up before this feature

The API has to know that two environments belong to the same tenant. New environments are told when they are created. For environments that already existed, opening **Settings → Copy and sync** and comparing them is enough; to tell every environment at once, run `pnpm --filter admin provision:backfill` on the Admin UI's host. Until then a sync with keys alone answers `422 NOT_A_SIBLING`.
