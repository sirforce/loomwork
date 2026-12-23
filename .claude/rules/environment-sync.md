---
paths:
  - "api/src/modules/sync/**"
  - "api/src/modules/transfer/**"
  - "admin/src/lib/environment-sync.ts"
  - "admin/src/app/api/sync/**"
---

# Copy and sync between environments (spec 078)

`api/src/modules/sync/` (API), `admin/src/lib/environment-sync.ts` + `admin/src/app/api/sync/route.ts` (Admin UI),
Settings → Copy and sync, and "Copy to…" in the editors. Public description: `website/src/content/docs/copy-and-sync.md`.

- **Each environment answers for itself, with its own key.** Source: `manifest`, `package`, `record`. Target:
  `compare`, `run`. Nothing in the API reads another environment's content. The one exception is a file's bytes
  (`siblingMedia` in the import): only when the database says the file belongs to an environment of the same
  tenant. Do not add a route that takes "the other environment's id" and reads it.
- **Origin keys** (`originKey` on Page, Post, CollectionItem, Media, ContentNote, ContentNoteReply) are the
  identity across environments. Environments share one database, so **an id can never be reused in another
  environment**: anything new that must be "the same thing" in two environments needs an origin key.
- **Checksums** (`manifest.ts`, pure) must be the same for the same content everywhere: file addresses become
  `media:<key>`, references to collection items become `item:<key>`, a product's stock is left out, version
  numbers and dates are not part of it. A new field that belongs to an environment must be left out there too,
  or every thing will show as different. Only names and hashes leave the module, never values.
- **What never moves** is decided in `run()`: `site`, settings, integrations, schedules and notes sections of
  the package are dropped and re-applied from the signed `sync` section under its own rules. Stock is put back
  from the target for every SKU it has. Do not pass a package's `site` to the import from here.
- **A package is signed** (`installationMac`, over the package's checksum and the whole `sync` section) and
  good for 24 hours. `run()` calls `assertFromSource` first. Anything new that travels beside the package goes
  **inside** the `sync` section so that it is signed.
- **Roles are the API's**: Admin for everything; an Editor for exactly one page, post or item, arriving as a
  draft, no schedule, no type added or changed (`assertSingleCopy` in both `buildPackage` and `run`). The
  Admin route only checks Editor-or-above in both environments and the typed name.
- **Content is written by the import**, not the content services: no hooks, no per-item webhooks or audit
  entries, on purpose (decision 7). One audit entry per side, one `requestShareCards`, and one webhook event
  `environment.synced` per run that changed something (counts and kinds, never content).
- **Removals** happen inside the import's transaction (`after`), only for things the comparison of the source's
  whole manifest says are `only_target`, as soft deletes: those named in `remove`, and all of each kind in
  `replace` (`replace_all` = every kind). Forms, types, collections and authors are never removed. A product
  held by a paid, unfulfilled order is removed with a warning (`commerce.removed_with_orders`), not refused.
- `importPackage` options added for this: `adoptOrigin`, `pairs`, `originRefs`, `siblingMedia`, `after`.
  Ordinary imports pass none of them.
- **Types change through `bringModel`** (`content-model.ts`, spec 079), before any content is written: it repeats the
  source's renames (`ContentModelRename`, in the signed section), changes components for every type that shares them and
  retires removed fields. It leaves the package's types with the schema they have here, so the import writes the same.
