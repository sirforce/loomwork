# Spec 079: Content model editor, and page types the API keeps whole

Status: **implemented and deployed** (22 and 23 December 2026): the API fix, content checked against its type,
types that change together with their content, the component library, history, the Content model screen, a second
review, and editing presence. Written 21 December 2026 from a question of Brent's
("how do page types get created, and is that missing in the API and UI?") and an interview the same day. Every
decision in section 5 was given or confirmed by Brent then.

## 1. What is asked

Page types (and collections) define the fields an editor fills in. Today they can only be made by sending JSON
to the API, by importing a package, by syncing from another environment, or by an AI agent through the MCP
server. A site owner cannot make or change one in the Admin UI. Make that possible, and make the API keep what
it is given.

## 2. What exists

- **Page types**: `GET/POST/PATCH/DELETE /v2/admin/page-types/` (Admin; reads with any key). A type is
  `{ name, slug, schema: { fields, components?, seo? } }`. A type with pages cannot be deleted.
- **Collections**: the same on `/v2/admin/collections/`. Collections have no components; repeaters with nested
  fields are validated recursively.
- **Field types**: short text, long text, rich text, number (with `format: money`), date, dropdown, yes/no,
  media, reference (to pages of a type, or to items of a collection), repeater (nested fields), component (one
  block), component picker (a list of blocks chosen from a set: the "sections" of a page).
- **Components** are defined inside each page type (`schema.components`), so the samples repeat the same 13
  blocks in four types.
- **Other ways in**: package import (samples, demo installs), Copy and sync (spec 078), MCP tools
  `create_page_type`, `update_page_type`, `create_collection`.
- **Admin UI**: a field editor for every field type when editing content; a type is chosen when a page is
  created. **No screen to make or change a type or collection.** (Listed as future work in `CLAUDE.md`.)
- **Content is not checked against its type by the API.** `required`, number limits and dropdown choices are
  only enforced by the Admin UI's form. A key or an agent can save anything, including fields the type does not
  have.

## 3. Gaps

1. **The page type routes drop part of a schema (a bug).** Their validation knows only top-level fields:
   - the `fields` inside a repeater are removed;
   - the `components` a component picker may offer, and the `component` a component field uses, are removed;
   - the type's `components` (the block definitions) are removed.

   The request still succeeds. The sample types survive only because package import skips this validation.
   Created through the API or the MCP tools, "home" loses its sections and "itinerary" its days. This breaks the
   API-first rule.
2. No content model screen in the Admin UI.
3. Nothing keeps content and types consistent when a type changes: a renamed field leaves its values behind
   under the old key, a removed field's values stay in every version with no way to see or remove them.
4. No history of type changes, and no way back except a backup.
5. Components cannot be shared between types.

## 4. Design

### 4.1 The API keeps a type whole (the bug, first)

- One schema definition, shared by page types, collections and components: fields with nested `fields` for
  repeaters, `component` for a component field, `components` (allowed list) for a picker. Collections keep
  refusing component fields.
- Unknown keys in a field are **refused** with the path (`schema.fields[2].colour`), never dropped. A
  reference to a component, collection or page type that does not exist is refused.
- A test sends every sample type and collection through the API and reads it back unchanged; the same for the
  MCP tools.

**As built** (`api/src/modules/content-model/schema.ts`; tests in `api/tests/db/content-model.db.test.ts`):

- What is sent is stored: `required: false` and `multiple: false` are no longer added to every field.
- A reference the stored type already had may stay when its target was deleted since, so that such a type can
  still be saved. Component names get no such exception: their definitions are in the same schema.
- Types that refer to each other are created first and get their references with a `PATCH`.
- Collections kept any unknown property before. They now refuse them too.
- The MCP tools take `components` and nested `fields`. `update_page_type` used to send a type back without its
  components, even for a change of SEO alone; it keeps them now. `create_collection` takes repeaters.
- An unknown property in a type's `seo` block, or in its `sitemap`, is refused too. The site settings' own `seo`
  for posts shares the definition and is as it was.

### 4.2 A shared component library

- New resource `/v2/admin/components/` (Admin to change, any key to read): `{ key, name, fields }`. A type's
  component picker and component fields name components by key.
- **Moving to it**: on the first save of a type through the new API, or by a one-off migration, the
  definitions inside each type are taken into the library. Identical definitions with the same key become one;
  different definitions with the same key keep both, the second renamed (`gallery_2`) in that type, and the
  report says so. Stored content is not touched (content names a block by its key; a renamed key is rewritten
  in that type's content, as in 4.4).
- Delivery and the editor read components from the library. For a while a type may still carry inline
  `components`; they are read when the library has none of that key (so old packages keep working).
- Packages and Copy and sync carry the library as its own kind (`component:<key>`), as types are.

**As built** (`library.ts`, `library-store.ts`, `components.ts` and `components.routes.ts` in
`api/src/modules/content-model/`, `transfer/components.ts`, `sync/content-model.ts`; tests in
`api/tests/db/components.db.test.ts`, `api/tests/db/sync-content-model.db.test.ts` and
`api/tests/unit/content-model/library.test.ts`):

- **The library is the truth, and a page type keeps a copy** of the definitions it uses in `schema.components`, written
  in the same transaction. Everything that reads a type's schema (delivery, the editor, generated types, older
  packages) works as before, and no read needs a second lookup.
- **The move does not rename anything.** This section asked for a differing definition to become `gallery_2` at once,
  but section 6 forbids changing any delivery answer, and a renamed block disappears from a live site. So the
  migration takes the definition most types have; a type with another keeps its own, is listed (`differs_in`), and is
  settled on purpose with `…/components/:key/separate/`. Imports do the same.
- One page type cannot change a component others share (409). A component only it has, it can.
- Changing a component runs 4.4 for each page type that shares it. Retired fields are listed and restored for the
  component as one.
- Renames are kept in `ContentModelRename` with an origin key, travel in the signed part of a sync, and are worked out
  against what the target has (`carriedRenames`): chains, swaps, renamed lists, and renames made by hand on both sides.
- A removal is recorded too, as a rename to nothing, so that a sync never gives a removed field's values to a later field
  of that name. A renamed field that then became another type is retired in the target, not renamed.
- A type that stops offering a component keeps its definition while content or a retired field has blocks of it, so that
  they follow the component. A new key reaches old versions and retired fields of every type.
- In a sync the library comes from the source's library only, never from what its page types carry.
- Deleting is refused while something offers the component, and needs its key typed while content holds blocks of it.
- Collections have no components still.
- **Not yet:** the client package has no call for the library (types carry the definitions).

### 4.3 The Content model screen (Admin UI)

**Settings → Content model**, with three lists: Page types, Collections, Components.

- **For each**: its fields in order, drag to reorder; add a field by choosing its type; per field the label,
  key (made from the label, editable), help text, placeholder, required, and the settings of its type (choices
  of a dropdown, limits of a number, money format, what a reference points to and whether it holds several,
  the nested fields of a repeater, the components a picker offers).
- **Type-level settings**: name, slug (fixed once pages use it), SEO defaults (spec 039/072, already in the
  schema), the URL pattern.
- **A preview** of the editor form as an editor will see it.
- **Use counts**: how many pages or items use the type, and, for a field, how many hold a value.
- **Who**: Admins and Owners change; everyone else sees it read-only (decision 7).
- **Outside Development** the screen says changes are usually made in Development and moved with Copy and
  sync, and asks to confirm (decision 3).

**As built** (`admin/src/components/content-model/`, `admin/src/lib/content-model/`, `admin/src/hooks/use-model.ts`;
tests in `admin/tests/unit/content-model/`, `admin/tests/unit/app/content-model-page.test.tsx` and, in a browser on a
fresh install, `admin/e2e/content-model.spec.ts`):

- The draft of a definition (`draft.ts`) remembers the path each field was loaded from. That is how a renamed key is
  sent as a rename, and not as one field removed and another added.
- A save, and restoring a version, go through one dialog that shows the API's preview first (`review-dialog.tsx`).
- A page type is sent without the library's components: the API adds them. Only definitions of its own are sent.
- The slug of a page type and the key of a collection are fixed from the start, not only once pages use them: the
  API has no way to change them.
- Use counts per field come from `GET …/usage/`, counted in the newest version of each item.
- As built (23 December 2026): two people on one type see each other (section 6, presence as in spec 076). The
  presence service and store of spec 076 have three more item types (`PAGE_TYPE`, `COLLECTION`, `COMPONENT`; keys
  `presence:<organizationId>:<TYPE>:<row id>`, a component by its row and not its key), with routes at
  `/v2/admin/{page-types|collections}/:id/presence/` and `/v2/admin/components/:key/presence/` (`modelPresenceRoutes`
  in `api/src/modules/presence/presence.routes.ts`). Viewers are present; Admins and Owners hold the lock and take
  over; the lock is soft and `STALE_MODEL` protects. `recordModel` tells presence of every version it writes
  (`onModelSaved`), and presence passes it on once the version is committed. The page keeps the presence
  (`useEditingPresence` in `[kind]/[name]/page.tsx`), since the editor is made anew after every save; the editor
  shows the content editors' `EditingBanner`, is read-only while someone else edits, and treats a save by someone
  else as it treats a refused one. Tests: `api/tests/db/model-presence.db.test.ts`, the last part of
  `admin/tests/unit/app/content-model-page.test.tsx`, and two people in two browsers in
  `admin/e2e/content-model.spec.ts`. Not built: a mark in the lists for what is being edited (it needs a route that
  reads the presence of every type).

### 4.4 Changes to a type that has content

Worked out before saving and shown in a preview; the same rules through the API.

| Change | What happens (decisions 1 and 2) |
|---|---|
| Label, help text, placeholder, order | Saved; content untouched |
| **Key** of a field with values | The values move to the new key in every version and language of every item of the type, in one transaction, after a preview with the count. The audit log records it. Delivery answers use the new key from then on: the preview says that sites reading the old key must change |
| **Remove** a field with values | The values stay stored and leave the editor and the API's answers. The field is listed as **retired**: it can be restored with its values, or purged for good (a second, typed confirmation; then gone except from a backup) |
| **Type change** of a field with values | Only between compatible types (short text ↔ long text, long text → rich text, a single reference → multiple, a number's limits); anything else is a remove and an add, with the retired field kept |
| Required added | Allowed; existing items that lack a value are counted in the preview and refused at their next publish (4.5) |
| Dropdown choice removed | Allowed; items holding it are counted, as for required |
| Delete a type or collection | Refused while it has pages or items (as today) |
| Delete a component | Refused while a type offers it; offered blocks already in content are listed |

**As built** (`change-type.ts`, `change-plan.ts` and `groups.ts` in `api/src/modules/content-model/`; tests in
`api/tests/db/type-changes.db.test.ts` and `api/tests/unit/content-model/change-plan.test.ts`):

- Retired values leave the content for tables of their own (`RetiredField`, `RetiredValue`), so no read has to
  hide them and no save can lose them. Complete backups carry them with the version history.
- Restoring gives each version its own value back. A version saved since gets the value of the version before it;
  inside a repeater or block, the entry that is otherwise the same gets it.
- A change is one transaction with the type locked, not a job with progress (section 6): it may take two minutes,
  as an import may, and is undone whole after that. A save of an item in the very moment of a rename can still
  land under the old key; the report then lists it as an unknown field.
- Short text → rich text is allowed too. Text is escaped and becomes paragraphs.
- A list or component field that has retired fields inside it cannot be removed until they are restored or purged.
- Published items that change send their webhook events. Hooks do not run, as for imports.
- Copy and sync repeats renames and retires fields in the target since step 4. Package imports do not.

### 4.5 The API checks content against its type (decision 5)

- **Unknown fields are refused on every save** (422 with the field names), retired fields included.
- **On publish** (and scheduled publishing, bulk publish, workflow approval, import of published content, and a
  sync that arrives "as it is"): required fields, number limits, dropdown choices, reference targets and nested
  repeaters and components are checked. A refusal lists every problem by field path. Drafts may be incomplete.
- Existing live content is not re-checked until it is next published.

**As built so far** (rules in `packages/forms/src/content.ts`; `api/src/modules/content-model/validate.ts`; tests in
`packages/forms/tests/content.test.ts` and `api/tests/db/content-validation.db.test.ts`):

- `GET /v2/admin/content-model/report/` and `POST /v2/content/:type/:id/validate/`.
- **Enforcement** (`api/src/modules/content-model/enforce.ts`; tests in `api/tests/db/content-enforcement.db.test.ts`):
  the page and collection services check every save, so routes, bulk actions, approvals and the MCP server are covered
  there; schedules, restored versions, imports and sync have a check of their own. All languages are checked before
  any is written.
- An unknown field whose value is stored already and unchanged is let through: a client cannot remove a key, so
  taking a field out of a type would otherwise lock every item that holds one. Since step 3 that only happens
  through an import or a sync, which do not retire fields.
- Restoring a backup is not refused. A package import is, unless it says `allow_invalid`.
- A schedule is checked against what visitors would get: the text published last, or the newest when there is none.
- What is checked is the newest version per language, because that is what Publish puts live.
- A `boolean` nobody ticked satisfies `required`. Rich text holding only empty tags does not.
- `title` is allowed on every page, whether its type lists it or not. Posts and pages without a type are not checked.
- A component left out altogether is only a problem when the component field itself is required.
- `maxLength` and `allowedTypes` are not checked: this section does not name them.
- The eight sample packages have no findings; a test imports each and runs the report.
- **Found on production with the report** (22 December 2026): 5 of 565 live items held copies of content where
  references belong, written by the Admin UI's editors. The editors are fixed, and
  `POST /v2/admin/content-model/repair-references/` puts the references back (`repair-references.ts`). It has to
  run on production before publishing is refused for such items.
- One validator in `packages/forms`-style shared code, used by the API and the Admin UI's form, so the two can
  never disagree.

### 4.6 History of the content model (decision 6)

- Every saved change to a page type, collection or component is a version: the schema, who, when, and a
  summary of what changed (fields added, removed, renamed, retired).
- Compare two versions side by side; **restore** one. A restore is a change like any other: the same preview,
  the same rules for content (a field that comes back gets its retired values back).
- Versions travel with complete backups; Copy and sync carries the current definition, not the history.

**As built** (`history-diff.ts`, `history-store.ts`, `history.ts` and `history.routes.ts` in
`api/src/modules/content-model/`; tests in `api/tests/db/model-history.db.test.ts` and
`api/tests/unit/content-model/history-diff.test.ts`):

- `recordModel` compares the whole model with the newest versions at the end of each write, so imports, syncs and the
  shop's installer are covered as well, and a new way to write cannot leave a gap.
- A page type's version is made when its own fields change, not when a shared component does. Restoring a type leaves
  shared components as they are.
- A restore follows each field through the renames since (`ancestry`), also when its key was given to another field. A
  retired field is found by the key it had last and the time it went, and one that was put back is the same field again
  (`returned` in the version's summary). What came back is taken further back until nothing more comes, because a list
  is retired as it was at the time. Random histories in `tests/db/model-random.db.test.ts`.
- Refused with `RETIRED_FIELDS_INSIDE` where a list with retired fields inside would have to go. Nothing is changed.
- A page type's version does not change with a component's, and no look at a copy can tell an old one from a change
  that was meant. So a `PATCH` whose `components` would change a library component says which version its copy is
  (`component_versions`, answered with every page type) and is refused with `STALE_MODEL` otherwise. The component's
  own `PATCH` needs none of this, and the Admin UI uses that.
- Second review (23 December 2026), in `tests/db/model-edges.db.test.ts` and `model-access.db.test.ts`: retired
  blocks follow their component; rows that look alike keep their own values; a page's `title` is never retired;
  removal records after a restore; `component_versions` instead of guessing at a copy's age.
- Not carried by a sync: a field removed and added again under the same key, when nothing else in the type differs
  (the types are equal, so there is nothing to sync). Backups do not hold `ContentModelRename`.
- The preview takes the same locks as the restore: on a very large type, saves of its content wait until it is done.
- The preview of a restore runs the restore and rolls it back, so the two cannot disagree.
- When a component gets another key, earlier versions name it by the new one: restoring one does not bring the old
  block name back.
- History goes away with the type or component it is about. Versions in a backup name no people.
- A stale save is refused with `base_version` (section 6).

### 4.7 API coverage

Everything the screen does through the API with a key:

| Capability | API |
|---|---|
| Make, change, delete a type or collection, keeping repeaters and components | existing routes, fixed (4.1) |
| Component library | `/v2/admin/components/` |
| Preview a change: what it does to content | `POST /v2/admin/page-types/:id/preview/` (same for collections and components) |
| Rename a field's key with its values | the change itself, with `renames: { old: new }` |
| Retired fields: list, restore, purge | `/v2/admin/page-types/:id/retired-fields/…` |
| History: list, compare, restore | `/v2/admin/page-types/:id/versions/…` |
| Check content without saving | `POST /v2/content/:type/:id/validate/` |

## 5. Decisions (Brent, 21 December 2026)

1. **Renaming a field's key moves its content**, after a preview with the count; audited.
2. **Removing a field, or an incompatible type change, keeps the values hidden** as a retired field that can be
   restored or purged later. Type changes only between compatible types.
3. **Editable in every environment**; outside Development the screen warns and asks to confirm (Copy and sync
   is the usual way to move a change).
4. **One shared component library per environment**, used by any type; existing per-type components are merged
   into it.
5. **The API checks content against its type on publish**; unknown fields are refused on every save; drafts
   may be incomplete.
6. **History with compare and restore** for page types, collections and components.
7. **Admins and Owners only** change the content model; everyone else reads it.
8. **Plan first**: this spec is committed and nothing is built until Brent says so.

## 6. Risks to design for

- **Sites reading a renamed key** break silently: the preview names it, the docs say so, and the change log of
  the type shows it. (A short-lived alias was considered and left out: two names for one value is how content
  drifts.)
- **Large types**: moving a key or purging a retired field touches every version of every item. Done in batches
  in one job with progress, like imports; the type is locked against other changes while it runs.
- **Validation on publish** will refuse content that was published before the rules existed when it is next
  published. The preview of a rule change counts the items; a report lists every item that would be refused
  now, so an Admin can fix them first.
- **The shared library migration** must not change any stored content or any delivery answer. A test runs every
  sample package through it and compares the API's answers before and after.
- **Sync and packages**: the component library becomes a kind of its own (078's manifest, export, import); a
  package from before this spec, with inline components, must still import.
- **Editing presence** (spec 076): two Admins editing one type see each other, and a stale save is refused.

## 7. Order of work

1. **The API fix (4.1)**, with the round-trip test of every sample type, and the MCP tools. Small, shippable
   alone.
2. Content validation on publish (4.5) and the shared validator.
3. Preview of a change, key renames, retired fields (4.4), through the API.
4. The component library and its migration (4.2), packages and sync.
5. History (4.6).
6. The Content model screen (4.3).
7. The gates of the 065 run: authorization matrix, a fresh-install proof that builds a site's model in the
   screen and fills it, an independent review, docs.

## 8. Still to answer

1. Should a URL pattern change on a type (which moves every page's address) create redirects automatically,
   as a slug rename does today?
2. Field-level permissions (some fields only Admins may fill) are not in this spec. Wanted later?
