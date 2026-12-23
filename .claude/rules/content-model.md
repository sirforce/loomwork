---
paths:
  - "api/src/modules/content-model/**"
  - "api/src/modules/admin/page-types.routes.ts"
  - "api/src/modules/admin/collections.routes.ts"
  - "admin/src/components/content-model/**"
  - "admin/src/lib/content-model/**"
---

# Content model (spec 079)

Design and decisions: `specs/implemented/079-content-model-editor.md`. Public description: `website/src/content/docs/content-modeling.md`.

- **Never write `PageType.schema`, `Collection.schema` or `Component` directly** from a new route. Types go through
  `createPageType`/`updateType`, components through `components.ts`: content, retired fields and the library follow.
- **The library (`Component`) is the truth; `schema.components` is a copy** of what the type uses. A copy that is not
  the library's is the type's own and does not follow it (`differs_in`). Readers use the copy, never a second lookup.
- Every write starts with `lockModel(tx, organizationId)`: one component change writes several types.
- A key that is renamed is recorded (`recordRenames`), or a sync will retire the field in the target.
- A field that holds a component's group is `shared` in `groupOf`; a list inside a component is not. Do not tell them
  apart by the container's name.
- After every write, in the same transaction: `recordModel(tx, organizationId, { source, renames })`. It finds out by
  itself what changed; it only has to be told of renames.
- `restoreVersion` moves content in steps (`goBack` in `history.ts`). Its preview is the same code, rolled back.
- **A field is known by its history (`ancestry`), never by its key**: another can have the key now. Whoever puts a
  retired field back tells `recordModel` (`returned`), or a later restore takes it for a new one.
- A removal is recorded as a rename to `''` (`REMOVED`), so that a sync does not give its values to a later field of that
  name; putting the field back takes the record away (`unremove`).
- A type that stops offering a component keeps its definition while content or a retired field has blocks of it
  (`withHeld`): otherwise a change to the component passes those blocks by.
- Use `LIMITS` for every transaction that calls `lockModel`, and call it before the first write.
- A copy in `schema.components` cannot be told from an old one by looking at it: a page type's change to a library
  component needs `component_versions` (`assertFreshComponents`). Tests and clients read the type first.
- Blocks inside a retired field are content too: `change()` transforms them for renames and conversions, and refuses
  (`RETIRED_FIELDS_INSIDE`) what it cannot carry. A page's `title` (`BUILT_IN`) is never taken out of content.
- Look up components by own key only (`has()`): `constructor` is a valid component key.
- After a change to `history.ts`: `MODEL_RANDOM=35 MODEL_SEED=<n>` with `tests/db/model-random.db.test.ts` (more runs in
  a minute than about 40 meet the API's rate limit).
- The Admin screen edits a draft (`admin/src/lib/content-model/draft.ts`) whose fields know the path they came from
  (`was`). Never rebuild a draft from its fields halfway: renames would become a removal and an addition.
- Presence on the Content model screen is spec 076's (`api/src/modules/presence/`), with the item types `PAGE_TYPE`,
  `COLLECTION` and `COMPONENT` (a component under its row id, found by key in the caller's organization first). Admins
  hold the lock; it is soft. `recordModel` calls `onModelSaved` **inside the transaction**: presence publishes `saved`
  only once the version can be read. In the Admin UI the page holds `useEditingPresence`, not the editor (it is remade
  after every save); `ownChangePending()` keeps a tab from reporting its own save.
- Never send a page type's copies of library components back: `bodyOf` leaves them out, or the type gets its own.
