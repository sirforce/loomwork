---
title: Content modeling
description: Field types, references, components and repeaters, and how to design page types and collections that render cleanly on any front end.
updated: 2026-12-23
---

Your **content model** is the set of page types and collections in an environment. A good model describes *what* content is (a product, a location, a question and answer), not how one page happens to look today.

## Schemas

Page types and collections each have a schema: a list of field definitions. This is a page type, in a file `case-study.json`:

```json
{
  "name": "Case study",
  "slug": "case-study",
  "schema": {
    "fields": [
      { "key": "headline", "type": "short_text", "required": true },
      { "key": "client", "type": "short_text" },
      { "key": "hero_image", "type": "media" },
      { "key": "industry", "type": "dropdown", "options": ["Retail", "Health", "Finance"] },
      { "key": "body", "type": "wysiwyg" },
      { "key": "related", "type": "reference", "reference_type": "page", "page_type": "case-study", "multiple": true }
    ]
  }
}
```

Create it with a write key:

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/page-types/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d @case-study.json
# { "data": { "id": "…", "name": "Case study", "slug": "case-study", "schema": { … }, "version": 1, … } }
```

The answer has the type's `id`. The requests below that change or read one type use it as `$ID`: it is the id, not the slug. A collection is made the same way at `/v2/admin/collections/`, with a `key` in place of the `slug`.

Field keys are lowercase with underscores (`hero_image`), starting with a letter. A page type's `slug` and a collection's `key` are lowercase letters and digits with hyphens (`case-study`), and can't be changed later. A component's key starts with a letter and may have digits, `_` and `-`.

You can build the model in the Admin UI, under **Settings → Content model**, or through the API: page types under `/v2/admin/page-types/`, collections under `/v2/admin/collections/`, components under `/v2/admin/components/`, with a write key. Schemas also travel in [export packages](/docs/backups/) and with [Copy and sync](/docs/copy-and-sync/), so you can model in Development and bring the model to other environments.

### In the Admin UI

**Settings → Content model** lists the page types, collections and components of the environment, and how much each is used. Admins and Owners change them; everyone else can look.

1. Choose **New page type**, give it a name and a slug, and add its fields. Each has a label, a key (made from the label until you type one), help text, and the settings of its type. Drag fields into order, or move them with the arrows.
2. **Form preview** shows the form as editors will see it, before you save.
3. **Settings** has the name, the address on your site, and the defaults for search engines.
4. **Review and save** first says what the change does to content that exists: which values move, which fields are taken out and in how many items, and which items need something before they can be published again. Nothing happens until you confirm.

Outside Development you are asked once more: usually you change the model in Development and bring it along with Copy and sync.

**Removed fields** keeps fields that had values, to put back or delete for good; the API calls them *retired fields*. **History** compares versions and restores one. Both are explained [below](#changing-a-type-that-has-content).

Two people can have the same page type, collection or component open. The screen shows who else is there, and one of them edits at a time: the first to open it. The others read it until they choose **Take over** (Admins and Owners), which the one who was editing is told. When someone saves, everyone else who has it open is told at once and offered the newest version; changes of your own that are not saved yet stay on the screen, and cannot be saved over the newer version. This is the same as in the editors of content: see [Editing together](/docs/editing-together/#the-content-model).

## Field types

| Type | JSON value | Pages | Collections | Notes |
|------|------------|:-----:|:-----------:|-------|
| `short_text` | string | ✓ | ✓ | One line; titles, names, slugs |
| `long_text` | string | ✓ | ✓ | Plain multi-line text |
| `wysiwyg` | string (HTML) | ✓ | ✓ | Rich text, edited with a Tiptap editor |
| `number` | number | ✓ | ✓ | `min` and `max` optional |
| `date` | string (ISO 8601) | ✓ | ✓ | |
| `dropdown` | string | ✓ | ✓ | One of `options` |
| `boolean` | boolean | ✓ | ✓ | |
| `media` | string (URL) | ✓ | ✓ | A media library URL |
| `reference` | object or array | ✓ | ✓ | Another page or collection item; `multiple` for a list |
| `component` | object | ✓ | | A named group of fields |
| `component_picker` | array | ✓ | | A list of mixed components, in order |
| `repeater` | array | ✓ | ✓ | A repeating group of fields |

Every field can be `required` and can have a `default`.

### Defining fields

A repeater's `fields` are the fields of each entry. A component picker lists the `components` it offers and a component field names its `component`. Both name components by key: one from the environment's [component library](#the-component-library), or a new one defined in this type's `components`:

```json
{
  "fields": [
    { "key": "title", "name": "Title", "type": "short_text", "required": true },
    { "key": "sections", "name": "Sections", "type": "component_picker", "components": ["hero"] },
    { "key": "opening_hours", "name": "Opening hours", "type": "repeater", "fields": [
      { "key": "days", "name": "Days", "type": "short_text" },
      { "key": "hours", "name": "Hours", "type": "short_text" }
    ] }
  ],
  "components": {
    "hero": { "name": "Hero", "fields": [{ "key": "headline", "name": "Headline", "type": "short_text" }] }
  }
}
```

Besides `key` and `type`, a field can have `name`, `description`, `placeholder`, `required`, `default`, `multiple`, `options`, `min`, `max`, `maxLength`, `format`, `currency`, `allowedTypes`, `reference_type`, `page_type` and `collection_key`.

Three of these need a word:

- `format` (number fields): `"money"` says the number is an amount of money, stored as a whole number of the
  currency's smallest unit (1850 for $18.50). The Admin UI then shows a currency input. No other value has a meaning.
- `currency` (number fields with `format: "money"`): the three-letter code of the field's default currency, such as
  `USD` or `EUR`.
- `allowedTypes` (media fields): a list of the kinds of file the field is meant for, such as `["image"]`. It is kept
  with the schema for your own tools to read. The API does not check values against it.

The API stores a schema exactly as you send it, or refuses it. The one thing it adds is the definition of a component that you only name, from the [component library](#the-component-library).

- **An unknown property is refused** (`400`), with its path: `schema.fields[2].colour`. The same goes for the `seo` block.
- **A reference to something that doesn't exist is refused** (`422`): a component that is neither in `components` nor in the [component library](#the-component-library), or a `collection_key` or `page_type` that isn't in the environment. If two types refer to each other, create both first, then add the references with `PATCH`. A reference that was already saved doesn't block later changes when its target is deleted.

`PATCH` replaces the whole `schema`: send every field you want to keep, and the `seo` block. Components are the exception. A component that a field names is filled in from the library, so leave `components` out unless you define a new one. To change a library component through the one page type that has it, send back `component_versions` as you read it with the page type: without it, or when the component was changed since, nothing is saved (`409 STALE_MODEL`).

## References

A reference field points at pages (`reference_type: "page"`, optionally limited to one `page_type`) or collection items (`reference_type: "collection"` with a `collection_key`).

When you read content, the `levels` parameter (1 to 5, default 2) controls how deep references are expanded:

- `levels=1` returns references as API paths, such as `"/v2/pages/case-study/acme/"`.
- `levels=2` expands the first level into objects with their fields.
- `levels=3` to `5` expand references inside references.

Ask only for the depth you render. Deep expansion makes responses larger and slower.

## Components

A **component** is a reusable group of fields stored as one object, such as a hero:

```json
"hero": {
  "headline": "Build pages, not plumbing",
  "subheadline": "Structured content for every screen",
  "cta_text": "Get started",
  "cta_url": "/docs/quick-start/"
}
```

A **component picker** is an ordered list where each entry is one of several component types. It's how editors compose a landing page from blocks while you keep full control of the markup:

```json
"sections": [
  { "type": "feature_grid", "fields": { "title": "Why teams switch", "items": [] } },
  { "type": "testimonial", "fields": { "quote": "…", "author": "…" } },
  { "type": "cta_block", "fields": { "text": "Start free", "url": "/signup" } }
]
```

Each entry's `type` names a component, and `fields` holds its values. Render a picker by switching on `type`. When you update a picker through the API, send the whole array: partial updates replace it.

### The component library

Each environment has one library of components, and every page type that offers a component shares its definition. `GET /v2/admin/components/` lists them with the page types that use each (any key works). A page type offers one by naming its key; its `schema.components` always holds the definitions it uses, so sites and generated types read them there.

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/components/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "key": "quote", "name": "Quote", "fields": [{ "key": "text", "type": "long_text" }] }'
```

You can also define a new component in a page type's `components`: it goes into the library.

| To | Send | What happens |
|---|---|---|
| Change it for every page type | `PATCH /v2/admin/components/quote/` with `fields`, and `renames` for changed keys | The content of all of them follows, by the same rules as [a type](#changing-a-type-that-has-content). `POST …/quote/preview/` tells first |
| Change it for one page type only | `POST /v2/admin/page-types/$ID/components/quote/separate/` with a new `key` | That type gets a component of its own, and its blocks the new name. Then change that one |
| Give it another key | `PATCH /v2/admin/components/quote/` with only `key` | The blocks in all content get the new name. **Sites must know it** |
| Put a removed field back | `GET` and `POST …/quote/retired-fields/…` | As for a type, in every page type that shares it |
| Delete it | `DELETE /v2/admin/components/quote/` | Refused while something offers it. While pages still hold blocks of it, add `?confirm=quote`; the blocks stay in the content |

Changing a shared component through one page type is refused (`409`, `COMPONENT_SHARED`), because the others would change with it.

**Definitions that differ.** A page type can hold a definition of its own under a key the library also has. An import can leave that: it never changes a component that page types outside the package use. Such a type works as before, is listed under the component's `differs_in`, and doesn't follow changes of the library. To settle one, give it a key of its own (`separate`), or save the page type without that definition to use the library's.

The same happens on upgrading an installation from before the library, when each page type had its own copy. Copies that were the same became one. Where types had different definitions under one key, the library took the one most types have, and the others keep theirs.

### When a change is refused

A change to the model that can't be made answers `409` with one of these codes, and nothing is saved:

| Code | When |
|---|---|
| `STALE_MODEL` | `base_version` is not the newest version. Or a page type's `components` would change a component of the library without `component_versions`, or with ones that are no longer the newest: read the page type again, or leave the component out |
| `COMPONENT_SHARED` | A page type's `PATCH`, or `separate`, would change a component that other page types share |
| `COMPONENT_DIFFERS` | A page type defines a component differently from the library. Or a component gets a new key while a page type has a definition of its own under the old one |
| `COMPONENT_KEY_TAKEN` | The new key of a component is in use |
| `COMPONENT_IN_USE` | Delete: a page type or another component still offers it |
| `COMPONENT_HAS_CONTENT` | Delete: pages still hold blocks of it. Send `?confirm=<key>` |
| `RETIRED_FIELDS_INSIDE` | A repeater, or a field that shows components, would be removed while [retired fields](#changing-a-type-that-has-content) belong inside it. Or a component's field would be removed while blocks of that component are kept in a retired field. Restore or purge those first |
| `FIELD_KEY_TAKEN` | Restoring a retired field: its key is in use again. Send another `key` |
| `NO_PLACE_FOR_FIELD` | Restoring a retired field: the list or component it was in is gone. Put that back first |
| `COMPONENT_MISSING` | Restoring a retired field: it uses components the type no longer has |

A slug or key that exists already also answers `409` (`ALREADY_EXISTS`). Deleting a page type that still has pages, or a collection that still has items, answers `400`.

## Repeaters

A **repeater** is a list of identical groups, such as opening hours or pricing rows:

```json
"opening_hours": [
  { "days": "Mon–Fri", "hours": "08:00–18:00" },
  { "days": "Sat", "hours": "09:00–16:00" }
]
```

## Checking content against its type

Content can stop fitting its type: a field becomes required, a choice is removed, or a referenced page is deleted. A report lists every such item:

```bash
curl "$LOOMWORK_API_URL/v2/admin/content-model/report/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"
# { "data": [{ "type": "page", "id": "…", "page_type": "landing", "slug": "pricing", "locale": "en", "problem_count": 1,
#     "problems": [{ "path": "sections[2].headline", "code": "required", "message": "Headline is required" }], … }],
#   "meta": { "count": 1, … }, "summary": { "checked": 120, "refused": 1, "by_problem": { "required": 1 } } }
```

It checks the newest version of each page and collection item in every language, so a waiting draft is what is checked, not the live text under it. Filter with `page_type` or `collection`. `status=live` (the default) covers published and scheduled items; `draft` and `all` are the other choices.

It finds empty required fields, numbers outside `min` and `max`, dropdown values that aren't offered, references to something that doesn't exist or is of the wrong type, fields the type doesn't have, and values of the wrong kind. An unticked `boolean` counts as an answer. Problems never include the value itself.

To check one item, or a change to it before you save it, send `POST /v2/content/page/$ID/validate/` (or `collection_item`), optionally with `locale` and `fields`. The answer has `valid` and the same `problems`. Nothing is saved.

If a problem says that a field "is not a reference", it may hold a copy of the content instead. That happens when a client reads content with its references expanded (the default) and saves it back; the Admin UI did this before 22 December 2026. When you read content to change it, add `levels=1`. To put the references back, with an Admin role:

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/content-model/repair-references/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" -d '{}'
```

That lists what would change. Send `{"apply": true}` to change it. Every version is corrected in place, so drafts stay drafts. A copy is only replaced when it is certain what it was made of; the rest are listed as `unresolved`. Run it in each environment that has copies.

Both checks need a write key. Posts and pages without a type aren't checked.

### What is refused

- **Every save, drafts included:** a field the type doesn't have.
- **Everything that puts content live:** any of the problems above. That covers publishing an item, changing a live one, bulk publishing, restoring a version as published, imports, and Copy and sync when content arrives live.

A draft may be incomplete. The answer is `422` with code `CONTENT_INVALID`, every problem is in `details.problems` (up to 200), and nothing is saved, in any language:

```json
{ "status": 422, "code": "CONTENT_INVALID", "message": "Not published: Headline is required",
  "details": { "problems": [{ "locale": "en", "path": "headline", "code": "required", "message": "Headline is required" }], "problem_count": 1 } }
```

Where nobody is waiting for the answer:

- **A schedule** that comes due is cancelled, and the audit log says why.
- **An approval** stands, but the item is not published; `publish_error` says why.
- **A bulk operation** reports it for that item and carries on with the rest.
- **An import or a sync** is refused whole. A dry run lists the problems under `warnings`. `"allow_invalid": true` on `POST /v2/admin/import/` imports the content as it is.
- **Restoring a backup** is never refused for this.

Content that is live already stays live until someone changes it.

## Changing a type that has content

`PATCH /v2/admin/page-types/$ID/` (or `collections/$ID/`) takes the content along. Everything happens at once or not at all, in every version and language. See what a change would do first; this changes nothing:

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/page-types/$ID/preview/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "schema": { "fields": [ … ] }, "renames": { "price": "cost" } }'
```

The answer counts the items and versions whose values would move, be retired or be converted, and lists the items that could no longer be published as they are.

| Change | What happens to the content |
|---|---|
| Label, help text, order, a new field | Nothing |
| New key, listed in `renames` | The values move to the new key. The type's SEO settings and review notes follow. **Sites that read the old key must change** |
| Field removed | Its values leave the content and the API's answers, and are kept as a *retired field* |
| Short text ↔ long text | Nothing |
| Text → rich text | The text becomes paragraphs that read the same |
| One reference or media file → several | The value becomes a list |
| Any other change of type | The old values are retired and the field starts empty |
| `required`, limits or choices | Nothing, but items that don't fit are refused when they are next published |

`renames` names a field by its path in the type as it is: `price`, `days.place` inside a repeater, `components.hero.headline` in a component. Without it, a field with a new key counts as one removed and another added.

Every page has a `title`, whether its type lists a field with that key or not. Removing or renaming such a field never takes the titles away.

**Retired fields** are listed at `GET /v2/admin/page-types/$ID/retired-fields/`. `POST …/retired-fields/$FIELD_ID/restore/` puts one back with its values, also in content saved since. If its key is in use again, send another `key`. `DELETE …/retired-fields/$FIELD_ID/?confirm=<key>` deletes the values for good. Backups include retired fields; package exports and Copy and sync don't carry them.

**Copy and sync** repeats the change in the other environment when you sync the type: renamed keys take the content there with them, and removed fields are retired there. A type that is the same in both environments has nothing to sync, also after a field was removed and added again under the same key: the values in the other environment stay. The preview says what would happen. An **import** of a package doesn't do this: values of a field that is gone stay in the content, and those items can be saved and published while the value is unchanged.

### History

Every change to a page type, collection or component is kept as a version: the definition, who saved it, when, and which fields were added, removed, renamed or changed. Imports and syncs make versions too. What was there when you upgraded is version 1.

| To | Request (the same under `collections/$ID` and `components/$KEY`) |
|---|---|
| List them, newest first | `GET /v2/admin/page-types/$ID/versions/` |
| Read one | `GET …/versions/3/` |
| Compare two | `GET …/versions/compare/?from=3&to=7` |
| See what restoring one would do | `POST …/versions/3/preview/` |
| Restore it | `POST …/versions/3/restore/` |

Restoring takes the content along: renamed fields get their old keys back, fields that are newer are retired, and fields that were removed come back with their values. It is a new version, so you can go forward again. Restoring a page type leaves shared components as they are; they have versions of their own. A field is followed through its history, not by its key: values that were removed under a later key come back, and never those of another field that had the same key.

**Two people at once.** A type or component has a `version` number. Send it as `base_version` with your `PATCH`, and if someone saved in between, nothing is written and the answer is `409` with code `STALE_MODEL`.

Complete backups carry this history, without the names of people. Package exports and Copy and sync carry the current definitions only.

`GET /v2/admin/page-types/$ID/usage/` (and the same for collections and components) counts the items that have something in each field.

## Modeling tips

- **Model meaning, not layout.** Prefer `summary` and `hero_image` over `left_column_text`.
- **Use collections for anything listed or reused**: FAQs, authors of case studies, store locations. Reference them from pages.
- **Keep rich text for prose.** Structured facts (price, date, address) belong in their own fields so sites, feeds and JSON-LD can use them.
- **Respect length limits.** Titles and slugs up to 255 characters (aim for 100); short descriptions up to 500 (aim for 200); rich text up to 100,000 characters.
- **Plan URLs early.** Each page type can have a `url_pattern` (for example `/case-studies/{slug}`) used for canonical URLs, sitemaps and automatic redirects. See [Rendering SEO](/docs/seo/).
