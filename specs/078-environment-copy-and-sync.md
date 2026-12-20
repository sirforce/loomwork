# Spec 078: Copy and sync between environments

Status: **plan only. Nothing is built until Brent says so.** Written 19 December 2026 from an interview with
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
