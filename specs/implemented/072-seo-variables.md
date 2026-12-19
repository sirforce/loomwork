# 072: SEO variables

Status: implemented. Item 7 of [065](../065-handoff-workflow-security-content.md).

## Problem

A type's `title_template` already takes `{title}` and `{site_name}`. Nothing else does: an editor cannot write
"Review by {item.reviewer}" in a description, a site cannot set one description pattern for every item, and a
template whose variable is empty leaves `" | "` hanging in the title.

## Where variables work

| Place | Fields |
|---|---|
| An item's SEO values (`seo`) | `title`, `description`, `og_title`, `og_description`, `og_image_alt` |
| A page type's or collection's `seo` (and the site's `posts`) | `title_template`, and new: `description_template` |
| Site settings | new: `seo_defaults: { title_template, description_template }`, used by every kind whose type sets none |

Order for a title: the item's `seo.title`, the type's `title_template`, the site's default template, the item's
title. For a description: the item's `seo.description`, the type's `description_field`, the type's
`description_template`, a post's own summary, the site's default template, then the existing fallbacks (the
answer, the start of the text). Each is resolved where it is used. A description from a template is text (markup
of a rich text field is removed) and at most 500 characters.

## Variables

| Variable | Value |
|---|---|
| `{item.title}` | the item's title, as the API gives it |
| `{item.slug}`, `{item.summary}` | its slug; a post's summary |
| `{item.<field>}` | the field `<field>` of a page or collection item (text, a number, true or false) |
| `{site.name}` | the site's name |
| `{type.name}` | the page type's or collection's name; "Post" for a post |
| `{locale}` | the locale of the response (`en`, `fr-CA`) |
| `{page_number}` | the page of a paged view, from the request's `page_number`; empty for none and for page 1 |
| `{title}`, `{slug}`, `{summary}`, `{site_name}`, `{separator}`, `{fields.<path>}` | older spellings, accepted wherever variables are |

- Resolved by **the resolver of spec 066** (`@loomwork-cms/forms`), given this table instead of a form's: the
  same parsing, and the same rule that a value is never scanned for variables again (a title that contains
  `{site.name}` is shown as it is). Names are lower case and take no modifier. An object or a list is empty.
- **An empty variable is removed with what it leaves hanging in the template's own text:** a separator (`|`,
  `-`, `–`, `—`, `·`, `•`, `:`, `/`, `»`, and the site's `title_separator`) at an end or doubled, a comma or
  colon written before it, an empty pair of brackets or quotes, the space around it.
  `{item.title} | {item.city} | {site.name}` with no city is `Title | Site`; `{item.name}, {item.role} |
  {site.name}` with no role is `Ann | Site`.
- **Values are never touched by that.** A value that starts with a dash keeps it, and the spaces inside a value
  (non-breaking ones too) are its own. So is every part of the template that no empty variable touched.
- JSON-LD is built as data from the resolved values and serialised as JSON. Nothing is spliced into JSON text.
- Templates are stored as written. Export, import and backups carry them unchanged; the API's `seo_fields`
  returns them as written, and `seo` returns the resolved text.

## Nothing that is already stored changes

This is the part the independent review turned over (see the end).

- **An item's own SEO text is filled only where the API noted, at a save, that it holds variables.** The note is
  `seo.variables`, a list of field names, kept by the API (`seo_fields.variables` shows it; what a client sends
  for it is dropped). A field joins the list when a save changes it to a text that uses a variable, stays on it
  while it is not changed, and leaves it when its text no longer has one. Text stored before this spec is on no
  list: `How to use {title} in a theme` is still shown exactly so. A post's older `seo_title` and
  `meta_description` are never on it.
- **A type's `title_template` means what it meant.** Every name it took before is read as it was and inserted as
  it is (`{title}`, `{name}` for a field, `{author.name}`, `{id}`; a field called `locale` still wins over the
  variable). A name that is none of those is looked up in the table; one that is nothing is empty, as before.
  The one change: what an empty name leaves hanging is tidied away, so no title ends in `" |"`.
- **Unknown variables are refused when the text is saved, not when something else is.** An item's text is checked
  when it is sent; the Admin UI sends only the SEO values that changed. A type's and the site's templates are
  checked when a save changes them. The schemas themselves take any text, so a package made before this spec
  imports, and a duplicate copies stored values as they are.
- Site default templates and description templates are new, so they take the table and the older spellings
  above, and nothing else. A type's templates may only name `{item.<field>}` for fields the type defines.

**Decision (agent):** the resolver gains one generic entry point, `resolveTextWith(template, lookup, options)`,
beside the form-shaped ones, and the SEO table lives next to it (`seo-variables.ts`) in the MIT forms package,
because the Admin UI's preview and the API must resolve the same way and both already use that package.

**Decision (agent):** `{page_number}` comes from a query parameter the site passes on single reads of pages and
posts (`?page_number=3`, 1 to 100000). The API does not know which page of a listing a visitor is on. It is empty
for page 1, so that "Blog {page_number}" reads "Blog" there; a word written around it ("Page {page_number}")
stays. Collection items are read in lists, which take no page number of a view.

**Decision (agent):** an API client that reads an item's `seo_fields` and sends all of them back is sending text:
a value with a name that is not a variable is refused then, and named. The remedy is to send what changed, as
the Admin UI does, or to fix the text.

**Known limits:** a separator of several words (`" - by - "`) is not recognised as one; the Admin UI's preview
does not know the response's locale or a custom `title_separator`, so `{locale}` previews empty.

## API coverage

| Capability | Route |
|---|---|
| Templates in an item's SEO values | the item's write routes (`seo`), `POST`/`PATCH /v2/pages/…`, `/v2/posts/…`, `/v2/content/…` |
| Templates on a type | `POST`/`PATCH /v2/admin/page-types/`, `/v2/admin/collections/` (`schema.seo`) |
| Site defaults | `PUT /v2/admin/seo/site/` (`seo_defaults`, `posts`) |
| Resolved text | every read with `seo` (`seo.title`, `seo.description`, `seo.open_graph`, `seo.twitter`, `seo.meta_tags`, `seo.json_ld`) |
| The page of a paged view | `?page_number=` on single-item reads |
| The variables that exist, for a picker | `GET /v2/admin/seo/variables/` |

MCP: the guide lists the variables; `update_draft` and the type tools already take `seo`.

## Admin UI

- The SEO tab's search and share previews show the resolved text, and the length bars count it.
- A line under the title field lists the variables; unknown ones are flagged before saving.
- Settings → SEO has the two site default templates.

## Tests

- Forms package: every variable; missing values; separators at the ends and doubled; unicode; values containing
  braces (not expanded again); control characters; no variables means no change.
- API unit: precedence; legacy names; page number; JSON-LD is data; unknown variables refused in each schema.
- API database: save and read through the routes; type field names checked; export and import carry templates
  unchanged; every sample package resolves to exactly what it did before.
- Admin: the preview.
- Fresh install: with a key alone.

## Independent review

A separate agent that did not write the code reviewed the change before the commit. It found no way for a
variable to reach anything but the item, and a single pass over values. It found that the first design changed
content that was already stored, which is what the section "Nothing that is already stored changes" now rules
out. Everything below was fixed, with tests, before committing.

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | `?page_number=` was accepted and ignored on posts | Passed through; tested |
| 2 | High | Share cards (spec 070) drew a share title with its braces | The resolved share title |
| 3 | High | `{item.title}` was empty when the type had an empty field called `title` | The item's title comes first |
| 4 | High | Existing title templates changed beyond the tidy-up: a field named like a variable lost to it, spaces and non-breaking spaces in values were rewritten, a value's own leading dash was eaten, lists and `{0}` came out differently | Old names first and inserted as they are; tidying works on the template only, values go in afterwards |
| 5 | High | Stored item text with braces (`How to use {title}`) was rewritten on read | Filled only where a save noted variables (`seo.variables`) |
| 6 | Medium | A stored text or template with a name that is no variable blocked unrelated saves in the Admin UI, duplicates, package imports, site settings and type edits | Checked only when that text is saved; schemas take any text; duplicates copy; the Admin UI sends what changed |
| 7 | Medium | The site's new default templates accepted any bare name | The table only |
| 8 | Medium | A post's `seo_title` and `meta_description` were filled without being checked | Never filled |
| 9 | Medium | Hanging separators were only removed between spaces: `Ann, \| Site`, `Title:`, `Title () \|` | Commas and colons before a gap, empty brackets and quotes, unspaced separators |
| 10 | Medium | The Admin UI's preview disagreed with the API (collection titles, image alt text, old text) | Same rules as the API; the two remaining gaps are listed above |
| 11 | Low | A description template inserted rich text with its markup, unbounded, and a site default came before a post's own summary | Text only, 500 characters, summary first |
| 12 | Low | The project's own website read `seo_fields` and would have shown braces | Reads the resolved text where a field holds variables |
| 13 | Low | Comments and docs that did not match | Corrected |
