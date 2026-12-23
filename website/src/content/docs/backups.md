---
title: Backups, export and import
nav: Backups, export, import
description: The portable Loomwork package format, full, selective and per-item export, import modes and dry runs, and stored backups with restore.
updated: 2026-12-23
---

Loomwork uses one portable format for exports, backups and sample content. Anything you export can be imported anywhere: back into the same environment (a restore), into another environment (promoting Development to Staging), or into another installation (a migration).

## The package format

A package is one JSON document:

```json
{
  "format": "loomwork-package",
  "version": 2,
  "exported_at": "2026-12-16T10:00:00.000Z",
  "source": { "name": "Acme / Production", "slug": "acme-production" },
  "manifest": { "sections": { "pages": { "items": 16, "bytes": 48213, "sha256": "…" } }, "media": [], "package_sha256": "…" },
  "scope": { "kind": "full", "items": [] },
  "page_types": [],
  "components": [],
  "collections": [],
  "authors": [],
  "categories": [],
  "tags": [],
  "pages": [],
  "posts": [],
  "collection_items": [],
  "media": []
}
```

- Content refers to other content by **natural keys** (slugs and collection keys), never database ids, so packages move cleanly between environments.
- Each item includes its latest version per locale, draft and published (not the full history).
- **Media** is either `inline` (file contents base64-encoded in the package) or `reference` (URLs only).
- **Webhooks and API keys are never exported.** They're secrets and belong to one environment.
- **Version 2** packages carry a manifest with checksums (below). **Version 1** packages, which have none, are still
  read: sample content packs and anything written by a tool or by hand are version 1.

## Checksums and Verify

Every package Loomwork writes has a manifest: a SHA-256 checksum for each section (`pages`, `posts`, `media`, …),
one for each media file in the package, and one over the manifest itself. A file that was cut off in a download or
damaged in storage is so found before anything is changed, and reported by section.

- **Verify** checks a package and changes nothing. In the Admin UI: the **Verify** button beside each backup and
  each nightly backup, and automatically when you choose a file to import.

  ```bash
  curl -X POST "$LOOMWORK_API_URL/v2/admin/verify/" \
    -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
    -d "{ \"package\": $(cat backup.json) }"
  curl "$LOOMWORK_API_URL/v2/admin/backups/<id>/verify/" -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"
  ```

- **Import and restore verify first.** A damaged package is refused with `422 PACKAGE_DAMAGED`, the damaged
  sections are named in `details.verification`, and nothing is changed, also on a dry run.
- **Override:** send `allow_damaged: true` (in the Admin UI, tick "Leave out the damaged parts") to import the
  rest. Each damaged section is skipped whole and each damaged file dropped, never half-applied; the report's
  warnings name them and the audit log records the override.
- A checksum shows damage. It does not prove who made the file: anyone who can edit a file can recompute it.
- **Editing a package by hand:** an edited version 2 package no longer matches its checksums. Remove `manifest`
  and set `version` to `1`; it is then imported unchecked, as before.

## Export

```bash
# Everything in the environment, with media files inline
curl -X POST "$LOOMWORK_API_URL/v2/admin/export/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "include_media": "inline" }' \
  -o production.loomwork.json
```

Select content with `items`:

| Selector | Exports |
|----------|---------|
| `page:<type>/<slug>`, `page:*/<slug>` | One page |
| `post:<slug>` | One post |
| `collection_item:<key>/<id>` | One collection item |
| `media:<id>` | One media file |
| `component:<key>` | One component of the [component library](/docs/content-modeling/#the-component-library) |
| `page_types`, `components`, `collections`, `authors`, `categories`, `tags`, `pages`, `posts`, `collection_items`, `media` | Everything of that kind |

```json
{ "items": ["post:cold-brew", "page:*/about", "collections"] }
```

Each item brings what it needs to import cleanly: its page type or collection schema, a post's author, categories and tags, and media referenced in its content. In the Admin UI, the **Export** action on a page, post or collection item downloads a package for that item.

A page type brings the components it uses, and `page_types` brings the whole library. Packages written before the component library carry the components inside each page type and still import. An older installation refuses a package that has `components`.

## Import

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/import/" \
  -H "Authorization: Bearer $LOOMWORK_STAGING_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{ \"mode\": \"merge\", \"dry_run\": true, \"package\": $(cat production.loomwork.json) }"
```

| Mode | What happens |
|------|--------------|
| `merge` (default) | Creates what's missing and updates what exists, matched by natural key (slugs and keys; collection items from another environment by their `slug` field) |
| `skip_existing` | Creates what's missing and leaves existing items alone |
| `replace` | Deletes the environment's content of every kind in the package, then creates. Use it to restore |
| `update_media` | Updates only media that already exist, matched by file name: a changed file is uploaded under a new URL and every reference to the old one (all versions of pages, posts and collection items, author photos, site settings) is rewritten in place; credits are updated. Nothing is created or deleted and no versions are added |

`update_media` also takes `replace_text`, a list of `{ "from": "…", "to": "…" }` replacements (each `from` at least 8 characters) applied the same way, for alt text and captions that described the old file. Sites are told to revalidate through the content webhooks. Old files stay in storage, since orders, backups and caches may still point at them. Restores don't take this mode.

Content that [does not fit its type](/docs/content-modeling/#what-is-refused) is refused when it would arrive live: `422 CONTENT_INVALID`, and nothing is imported. A dry run lists it under `warnings`. `"allow_invalid": true` imports it as it is. Restoring a backup is never refused for this.

`dry_run: true` returns the same report without writing anything:

```json
{ "data": { "created": 12, "updated": 3, "skipped": 0, "deleted": 0, "warnings": [] } }
```

Imports are transactional: if any database write fails, nothing is written. Inline media is uploaded to the target's storage first, and every URL in the content (fields, post bodies, featured images, author photos) is rewritten to point at the new copies. Packages can be up to 64 MiB by default (`TRANSFER_MAX_BYTES` on the API; raise it if you need larger packages).

## Backups

Backups are **complete** packages stored by the API, per environment, compressed in the content database. Beside
everything an export holds, a backup has:

| Section | Holds |
|---------|-------|
| `history` | Every version of every page, post and collection item, with its number, date and change summary. For the content model: every version of each page type, collection and component (without the names of people), and [retired fields](/docs/content-modeling/#changing-a-type-that-has-content) with their values |
| `schedules` | Scheduled publishing and unpublishing |
| `settings` | Languages, form settings, retention settings (site settings are in `site`), and review workflows (their definitions) |
| `integrations` | Webhooks (name, address, events, on or off) and payment providers (which, mode, on or off) |

**Work in flight is never in a package:** items in review and their history, preview links, and bulk operations. A
Replace restore deletes the content it replaces and creates it again, so reviews in progress on that content are
cancelled (their history is kept, with a note), its preview links are removed and queued bulk operations are
stopped; the report's `to_finish` says how many. A restore adds and updates review workflows by name and never
deletes one. On another installation their stages are restored without the people they named, because people
belong to an installation.

By default a backup holds **no secrets and no personal data**: no webhook or HTTP gate signing secret, no payment provider key,
no order, no form submission. [Review notes](/docs/workflow-scheduling/#review-notes) are in it as text, without who wrote them or who was
mentioned; those names are in an encrypted backup only, and come back only in the environment it was made in. To get a complete package without storing it, send `"complete": true` to
`POST /v2/admin/export/`.

### Personal data and secrets: encrypted with a backup password

Orders, form submissions and secrets are only ever written **encrypted**. Choose a level when you make the backup:

| `level` | Adds | Password |
|---------|------|----------|
| `content` (default) | Nothing | None |
| `personal` | `personal`: orders with their timelines, form submissions with their timelines, form statistics | Required |
| `everything` | Also `secrets`: the signing secrets of webhooks and HTTP gates, and payment providers' stored keys | Required |

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/backups/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "label": "Before the migration", "level": "everything", "password": "…", "hint": "the usual one" }'
```

- **The password is never stored**, logged or written to the audit log. It is used for that one request to derive
  the key (scrypt, then AES-256-GCM per section) and dropped. At least 12 characters.
- **A lost password cannot be recovered.** Nobody, including whoever runs the installation, can reset it. Without
  it the rest of the backup still restores; the encrypted sections do not.
- **The hint is stored unencrypted** with the backup and shown to anyone who can restore it. A hint that contains
  the password is refused.
- The encrypted sections have checksums like the others, over the ciphertext, so **Verify works without the
  password**. Files uploaded with form answers are not in a backup: it holds the responses, with each file's name,
  type and size, and not the files. After a restore, a response whose file is no longer in the environment's storage
  says so (the daily check of form uploads marks the answer `missing`; see
  [Forms](/docs/forms/#what-happens-to-a-file)), and a response copied into another environment never brings its
  files. Back up the storage bucket itself if the files matter.
- Payment provider keys stay sealed with the installation's own key inside the encrypted section. Another
  installation cannot open them, even with the password.

To restore the encrypted sections, send the password with the restore: `{ "password": "…" }`. Without it they are
listed as skipped (`encryption` in the report gives the hint) and everything else is restored. A wrong password is
refused with `422 WRONG_PASSWORD` and nothing is changed.

Personal data and secrets are restored **only into the environment the backup came from**, in `replace` mode: the
environment's orders, submissions and secrets are replaced by the backup's. Nothing is sent or charged: no email,
no webhook, no call to a payment provider. The safety backup made first is then encrypted with the same password,
so the orders being replaced are not lost. Into any other environment both sections are skipped, with or without
the password, unless single items are chosen between environments of the same tenant (see below).

| Route | Purpose |
|-------|---------|
| `POST /v2/admin/backups/` | Create a backup: `{ "label": "Before redesign", "include_media": true }` |
| `GET /v2/admin/backups/` | List backups |
| `GET /v2/admin/backups/{id}/` | Download a backup as a package |
| `POST /v2/admin/backups/{id}/restore/` | Restore. Mode defaults to `replace`; `dry_run` supported |
| `DELETE /v2/admin/backups/{id}/` | Delete a backup |

In the Admin UI, **Settings → Backups** does the same, and shows what each backup holds.

### Into another environment of the same tenant: choosing what crosses

Download a backup from one environment and import it into another of the same tenant with **Replace**, and the
preview lists what belongs to the source environment alone. None of it is carried over unless you tick it, one
item at a time, each with its own warning:

| Choice | What it does |
|--------|--------------|
| A webhook: **switch it on** | That one webhook is active in the target. Not while another environment of the tenant still calls the same address (the preview names it in `in_use_by`): two environments would call one site. A webhook that had a signing secret is only switched on when it has one here |
| A webhook: **copy its signing secret** | That one webhook gets the secret it had. Needs the backup password |
| A payment provider key, **one field at a time** | Copies that field into the target's settings for the provider, keeping what the target already has. The provider is not switched on. Refused when the key does not fit: another mode, or a live key on a test-only installation. The provider's own webhook signing secret is **never** copied: each environment has its own address at the provider |
| **Orders as marked copies** | Each order is copied as an imported test order: no link to the payment provider, and it cannot be fulfilled, refunded or changed, so nothing can act on it. Never copied twice |
| **Form submissions** | Copied, attached to the same form here, with a notice that personal data was copied. Never copied twice |

Keys, orders and submissions are in the encrypted part of a backup, so those choices need the backup password.

**Addresses are checked, so nothing is in use twice:**

- **Outgoing webhooks.** Before a webhook is switched on, its address is compared with the switched-on webhooks
  of the tenant's other environments (the same address written differently counts as the same). If one of them
  calls it, the webhook stays off and the report says who calls it. Give the copy its own address, then switch
  it on.
- **The provider's webhook address.** Every environment has its own address at the payment provider; it ends in
  the environment's id, so it cannot be shared or imported. After a Stripe key is copied, Loomwork asks Stripe
  which webhook endpoints the account has and the report says what it found. A copied key almost always comes
  with the source environment's address registered and not this one's.

```bash
# The preview's "options" lists what can be chosen
curl -X POST "$LOOMWORK_API_URL/v2/admin/import/" -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{ \"package\": $(cat backup.json), \"mode\": \"replace\", \"dry_run\": true, \"password\": \"…\" }"
# Then send the choices
#   "opt_in": { "webhooks": { "<id>": { "active": true, "secret": true } },
#               "provider_keys": { "stripe": ["secret_key"] },
#               "orders": "marked_copy", "form_submissions": true }
```

The report's `opted` lists what was carried over, and the audit log records it. **Between tenants or
installations none of this is offered**: personal data and secrets never cross, whatever is asked. The API knows
two environments belong to one tenant because the Admin UI vouches for it, signed, on the requests it makes.

### Restoring single items

You don't have to restore a whole backup. **Restore items…** beside each backup (and each nightly backup) opens a
browser of what it holds: one kind at a time (pages, blog posts, collection items, media, forms) with counts,
search, and a filter on how each item compares with the environment now: **Not here now**, **Different now** or
**Same as now**. Tick what you want, across kinds and pages, or select everything that matches a filter; preview;
restore.

- Nothing is deleted. An item that is not here is created; one that differs gets a new version, so the current
  one stays in its history.
- What a picked item needs comes with it: a page's type, an item's collection, a post's author, categories and
  tags, and the media it shows.
- A deleted collection item comes back under its own number when that number is still free.
- Settings, webhooks, version history, orders and secrets are never part of a picked restore.

### HTTP gates

[HTTP gates](/docs/hooks/) are in a complete package under `integrations`, without their signing secrets.

- **Back into the same environment**, they are set back to the package: a gate that still exists keeps its secret; a gate that had been deleted comes back switched off with a new secret (or as it was, when the backup's level is `everything`); gates added since are removed.
- **Into another environment**, they arrive switched off, each with a new secret, and that environment's own gates are not touched. Check each address, rotate the secret and switch the gate on. A form pipeline's hook step that named a gate must be pointed at the copy.

A gate that is switched off is not asked, so the actions it guarded go ahead unchecked until it is switched on again. The restore's `to_finish` list names each one.

```bash
# One page of pages that are no longer in the environment
curl "$LOOMWORK_API_URL/v2/admin/backups/<id>/contents/?kind=pages&state=missing&limit=50" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"
# Restore two of them (add "dry_run": true to preview)
curl -X POST "$LOOMWORK_API_URL/v2/admin/backups/<id>/restore/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "items": ["page:landing-page/about", "collection_item:faq/12"] }'
```

`contents` takes `kind`, `q`, `state` (`missing`, `different`, `same`), `offset`, `limit` (up to 200) and
`selectors_only=true` (every matching selector, up to 5,000). `kinds` in the answer has the totals per kind. The
same exists for nightly backups (`/backups/nightly/{date}/contents/`) and for a package file
(`POST /v2/admin/contents/` with `{ "package": … }`, then `items` on `/import/`). With `items` the mode is
`merge` (or `skip_existing`), never `replace`.

### What a restore does

A restore in `replace` mode returns the environment to the package. It always goes through the same steps:

1. **Verify.** A damaged package is refused (see above).
2. **Preview.** `dry_run: true` reports what would be created, updated, deleted and skipped, per kind and per
   section, and changes nothing.
3. **Confirm.** In the Admin UI you type the environment's name; for Production the tenant's name too.
4. **Safety backup.** The environment is backed up first, as "Before restore of …", and that backup is kept for
   seven days. Restore it to reverse a mistaken restore. The report names it in `safety_backup`. Send
   `"safety_backup": false` to skip it. This also applies to `POST /v2/admin/import/` with `mode: "replace"`.
5. **Restore**, in one database transaction: either all of it happens or none.
6. **Report.** `sections` says what happened to history, schedules, settings and integrations; `to_finish` lists
   what is left for a person to do.

Where the package comes from decides what is restored. `relation` in the report is `same` (this environment), `tenant` (another environment of the same tenant, on the same installation) or `other` (another tenant or installation):

| | Into the environment it came from (`same`) | Into another environment (`tenant`, `other`) |
|---|---|---|
| Content, media, schedules | Restored. Collection items keep their numbers | Restored. Collection items get new numbers; references are rewritten |
| Version history | Restored | Not copied: the copy starts from the latest versions |
| Settings | Restored | Restored; the site address stays the target's own |
| Webhooks | Set back; ones added since are removed. A webhook that had been deleted comes back switched off if it had a signing secret, because the backup does not hold it | Added **switched off** (their addresses are the source's sites). The target's own webhooks are kept |
| Payment providers | Switched on or off as in the backup, when the keys are still there | Not touched |
| Orders, form submissions (`personal`) | Replaced by the backup's, with the password | Not copied, unless chosen between environments of one tenant (below) |
| Signing secrets, provider keys (`secrets`) | Put back, with the password | Not copied, unless chosen one at a time between environments of one tenant; a provider's webhook signing secret never |

Three things a restore never does: shorten a retention period (the next clean-up would delete data; the longer
period is kept and listed under `to_finish`), change the audit log retention (a tenant setting), or invent a
secret. `merge` and `skip_existing` only add and update content, and leave history, settings and integrations alone.

Backups protect against mistakes, not against losing the server: they live in the same database. For disaster recovery, download packages to storage you control on a schedule, and back up PostgreSQL itself with your platform's tools.

## Sample content

Sample content packs use the same format, so you can load a demo site into any environment with an import.
