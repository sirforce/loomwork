---
title: Content modeling
description: Field types, references, components and repeaters, and how to design page types and collections that render cleanly on any front end.
updated: 2026-12-16
---

Your **content model** is the set of page types and collections in an environment. A good model describes *what* content is (a product, a location, a question and answer), not how one page happens to look today.

## Schemas

Page types and collections each have a schema: a list of field definitions.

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

Field keys are lowercase with underscores (`hero_image`), starting with a letter.

Page types are managed under `/v2/admin/page-types/` and collections under `/v2/admin/collections/` (an Owner or Admin session, or a write key). Schemas also travel in [export packages](/docs/backups/), so you can model in Development and import the model elsewhere. A visual schema editor in the Admin UI is planned.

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

A repeater's `fields` are the fields of each entry. A component picker lists the `components` it offers and a component field names its `component`; both are keys of the page type's own `components`:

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

The API stores a schema exactly as you send it, or refuses it:

- **An unknown property is refused** (`400`), with its path: `schema.fields[2].colour`. The same goes for the `seo` block.
- **A reference to something that doesn't exist is refused** (`422`): a component that isn't in `components`, or a `collection_key` or `page_type` that isn't in the environment. If two types refer to each other, create both first, then add the references with `PATCH`. A reference that was already saved doesn't block later changes when its target is deleted.

`PATCH` replaces the whole `schema`, so send everything you want to keep, `components` included.

### Checking content against its type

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
### Changing a type that has content

`PATCH /v2/admin/page-types/$ID` (or `collections`) takes the content along. Everything happens at once or not at all, in every version and language. See what a change would do first; this changes nothing:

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

**Retired fields** are listed at `GET /v2/admin/page-types/$ID/retired-fields/`. `POST …/retired-fields/$FIELD_ID/restore/` puts one back with its values, also in content saved since. If its key is in use again, send another `key`. `DELETE …/retired-fields/$FIELD_ID/?confirm=<key>` deletes the values for good. Backups include retired fields; Copy and sync and package exports don't.

An import or a sync that brings a type without one of its fields doesn't retire anything: the values stay in the content, and those items can be saved and published while the value is unchanged.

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

Each entry's `type` names a component in the page type's `components`, and `fields` holds its values. Render a picker by switching on `type`. When you update a picker through the API, send the whole array: partial updates replace it.

## Repeaters

A **repeater** is a list of identical groups, such as opening hours or pricing rows:

```json
"opening_hours": [
  { "days": "Mon–Fri", "hours": "08:00–18:00" },
  { "days": "Sat", "hours": "09:00–16:00" }
]
```

## Modeling tips

- **Model meaning, not layout.** Prefer `summary` and `hero_image` over `left_column_text`.
- **Use collections for anything listed or reused**: FAQs, authors of case studies, store locations. Reference them from pages.
- **Keep rich text for prose.** Structured facts (price, date, address) belong in their own fields so sites, feeds and JSON-LD can use them.
- **Respect length limits.** Titles and slugs up to 255 characters (aim for 100); short descriptions up to 500 (aim for 200); rich text up to 100,000 characters.
- **Plan URLs early.** With spec 039, each page type gets a `url_pattern` (for example `/case-studies/{slug}`) used for canonical URLs, sitemaps and automatic redirects. See [Rendering SEO](/docs/seo/).
