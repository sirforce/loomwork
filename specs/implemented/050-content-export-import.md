# 050 - Content Export, Backup and Restore

Part of the [open source launch roadmap](../038-open-source-launch-roadmap.md). Replaces the
content part of spec 032, whose backups recorded a manifest but no content and had no restore.

## Goal

Export, back up and restore content **in full, selectively, or per item**, with
one format for all three, so any export can be imported anywhere: back into the same
environment (restore), into another environment (promote dev → staging), into
another installation (migration), or as a sample content pack.

## The Loomwork package (format version 1)

A JSON document. Content refers to other content by **natural keys** (slugs and
keys), never by database ids, so packages are portable between environments.

```jsonc
{
  "format": "loomwork-package",
  "version": 1,
  "exported_at": "2026-12-17T10:00:00.000Z",
  "source": { "name": "Acme / Production", "slug": "acme-production" },   // informational
  "scope": { "kind": "full" | "selection" | "item", "items": ["post:cold-brew"] },
  "page_types":  [{ "slug", "name", "schema" }],
  "collections": [{ "key", "name", "schema" }],
  "authors":     [{ "slug", "first_name", "last_name", "email", "bio", "title", "profile_image", "social": {...} }],
  "categories":  [{ "slug", "name" }],
  "tags":        [{ "slug", "name" }],
  "pages":       [{ "slug", "page_type", "status", "published_at", "versions": [{ "locale", "title", "fields", "is_draft" }] }],
  "posts":       [{ "slug", "status", "published_at", "author", "categories", "tags",
                    "versions": [{ "locale", "title", "body", "summary", "featured_image", "featured_image_alt",
                                   "seo_title", "seo_description", "is_draft" }] }],
  "collection_items": [{ "collection", "ref", "status", "published_at", "versions": [{ "locale", "fields", "is_draft" }] }],
  "media":       [{ "ref", "filename", "mime_type", "size", "width", "height", "duration", "metadata", "url", "data" }]
}
```

- Versions: the latest version per locale and draft flag (not the full history).
- `media[].data` is base64 when exported with `include_media: "inline"`; with `"reference"` only the URL is kept.
- On import, media is re-uploaded to the target's storage and **every URL in content is rewritten**
  from the old URL to the new one (fields, post bodies, featured images, author images).
- Collection item `ref` is the source's numeric id, used only to resolve references inside the package;
  imported items get fresh numeric ids.
- Webhooks and API tokens are never exported (secrets; environment-specific).

## Selection and dependencies

`items` select content: `page:<type>/<slug>` (or `page:*/<slug>` for single pages), `post:<slug>`,
`collection_item:<key>/<ref>`, `media:<id>`, plus whole types: `page_types`, `collections`, `authors`,
`categories`, `tags`, `pages`, `posts`, `collection_items`, `media`.

Exporting an item includes what it needs to import cleanly elsewhere: its page type or
collection schema, a post's author, categories and tags, and media referenced by URL in its content.

## Import modes

| Mode | Behaviour |
|------|-----------|
| `merge` (default) | Create what's missing, update what exists (matched by natural key) |
| `skip_existing` | Create what's missing, leave existing items untouched |
| `replace` | Delete the environment's content of every kind the package contains, then create. This is a restore. |

`dry_run: true` returns the same report without writing anything. Imports are
transactional: if any database write fails, nothing is written.

## API (`/v2/admin`, write key or admin JWT)

| Route | Purpose |
|-------|---------|
| `POST /export/` | body `{ items?, include_media? }`; returns a package (full when `items` is omitted) |
| `POST /import/` | body `{ package, mode?, dry_run? }`; returns a report `{ created, updated, skipped, deleted, warnings }` |
| `POST /backups/` | Store a full package as a backup in object storage; body `{ label?, include_media? }` |
| `GET /backups/` | List backups |
| `GET /backups/:id/` | Download a backup package |
| `POST /backups/:id/restore/` | Import a stored backup (`mode`, default `replace`; `dry_run`) |
| `DELETE /backups/:id/` | Delete a backup |

New content-database model `ContentBackup` (id, organizationId, label, storageKey, size, counts, createdAt).

## Admin UI

- **Backups** (per environment): create a backup (optionally with media inline), list, download, restore
  with a dry-run preview, delete.
- **Export**: full or selective export to a downloaded package file.
- **Import**: upload a package, preview the dry-run report, choose the mode, import.
- **Per item**: "Export" on page, post and collection item editors downloads a package for that
  item (with its dependencies), importable anywhere.

## Tests

Database-backed (`pnpm test:db`): full round-trip export → import into an empty environment gives
equal content; selective and per-item exports include dependencies; merge, skip and replace modes;
dry run writes nothing; media is re-uploaded and URLs rewritten; another organization's content is
never exported or modified; collection item references survive renumbering.
