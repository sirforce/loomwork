# Spec 079: Content model editor, and page types the API keeps whole

Status: **step 1 (section 4.1, the API fix)** and the first part of step 2 (shared validator, report, check without
saving) are built, merged and deployed (22 December 2026). **The rest of step 2, refusing what does not fit, is built,
merged and deployed** (22 December 2026). **Step 3 (4.4) is built and
merged** (22 December 2026). **Steps 4 to 7 are plan only.** Written 21 December 2026 from a question of Brent's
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
- **Not yet:** Copy and sync brings the new definition but not the rename: the target's values stay under the old
  key. To be done with step 4, which changes what a sync carries. Renaming a component's own key is step 4 too.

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
