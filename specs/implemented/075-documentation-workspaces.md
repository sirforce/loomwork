# 075: Versioned documentation workspaces (lean)

Status: in progress. Item 10 of [065](065-handoff-workflow-security-content.md).

## Summary

A place for product documentation that has versions. A **workspace** (a product's docs) has **versions** (`1.4`,
`2.0`), one of which is the latest; each version has an ordered tree of **doc pages**. A new version starts as a
copy of an earlier one. Sites read a version by its label, or the latest one by the alias `latest`.

Doc pages are ordinary pages with three more facts (their version, their parent, their place among siblings), so
everything a page has works for them unchanged: version history, review notes, review workflows, preview links,
scheduling, SEO values, visitor access, hooks and webhooks.

Lean on purpose. Not in this spec, and nothing here closes the door on them: issues filed by readers, followers
of a page, AI drafting.

## Model

- **Workspace:** `key` (a slug, unique in the environment), `name`, `maintainers` (members of the environment,
  by email address), `locales` and `default_locale` (optional; the environment's when left out), `url_pattern`
  (where its pages live on the site; default `/docs/{workspace}/{version}/{path}`).
- **Version:** `label` (`2.0`, `next`: letters, digits, `.`, `-`, `_`; never `latest`), `status` (`draft`,
  `published`, `archived`), `is_latest`, `indexable`.
  - **Exactly one version of a workspace is the latest, once one is published.** The first version to be
    published becomes it. Making another the latest is one step that moves the mark; the database refuses a
    second mark (a partial unique index), so two people doing it at once end with one.
  - The latest version must be published. It cannot be archived, set back to draft or deleted: make another the
    latest first.
  - A draft version is read only with a write key and `preview=1`. An archived one is not delivered at all.
- **Doc page:** a page (`Page`) with `docVersionId`, `docSlug` (its name in the version, unique there),
  `docParentId` and `docOrder`. Its path is its ancestors' slugs and its own: `guides/install/linux`.
  - **Decision (agent):** a page's `slug` is unique in an environment, and the same doc page exists in several
    versions. A doc page's `slug` is therefore generated (`doc-<version>-<doc slug>`); `docSlug` is what people
    and URLs use. The generated slug is what the page editor, version history and the id-based routes address.
  - Doc pages are single pages (no page type) with the fields `title`, `body` and `summary`.
  - **They are left out of the ordinary page routes** (`/v2/pages/…`, page search) and are read through the
    docs routes, which know their paths.

## New version

`POST /v2/admin/docs/{workspace}/versions/` with a `label` and, optionally, `copy_from` (a label; the latest
version when left out; `null` for an empty version). The new version is a **draft**, and holds a copy of every
page of the source that is not in the trash: the newest content of each locale, **as a draft**, with the same
doc slug, parent, order, SEO values and visitor access. In one transaction: a version is never half copied.
**Decision (agent):** the copies are written directly, not through the page service, because the copy must be
all or nothing; a content event is sent for each copied page afterwards, as for any created draft.

## Delivery

With a read key (drafts with a write key and `preview=1`, as everywhere):

| Route | |
|---|---|
| `GET /v2/docs/` | The workspaces, each with its published versions and which is the latest |
| `GET /v2/docs/{workspace}/` | One workspace |
| `GET /v2/docs/{workspace}/{version}/` | The version and its **tree** of pages: slug, path, title, children, in order |
| `GET /v2/docs/{workspace}/{version}/{path…}/` | One page by its path: fields, SEO, breadcrumbs, previous and next page, the version it is in, and the same page's address in the latest version |

- `{version}` is a label or **`latest`**.
- A path that is not the page's real path (a wrong ancestor) is not found.
- Visitor access (spec 073) applies: a restricted doc page is absent from the tree and not found by its path
  without a matching claim, and the docs routes are part of the route sweep in the tests.

### Search engines

- **Canonical:** a page of the latest version is its own canonical. A page of an older version points at the
  page of the same path in the latest version, when there is one; otherwise at itself.
- **Older versions are `noindex`**, unless the version is marked `indexable`: such a version is found in its
  own right, so its pages are indexed and are their own canonical.
  Draft and archived versions always
  are.
- **Sitemap, `llms.txt`:** the published pages of the latest version (and of versions marked `indexable`), at
  their docs addresses, in the pages section. No doc page appears there at an ordinary page address.
- A share card is drawn for an indexable doc page like for any page.

## Roles

| | Viewer | Editor | Maintainer | Admin |
|---|---|---|---|---|
| Read workspaces, versions and trees in the Admin API | ✓ | ✓ | ✓ | ✓ |
| Create, edit, move and delete doc pages | | ✓ | ✓ | ✓ |
| Create a version (copy), publish, archive, make latest, change its label, delete a draft version | | | ✓ | ✓ |
| Create, rename and delete a workspace; set its maintainers, locales and URL pattern | | | | ✓ |

A **maintainer** is a member named on the workspace who is at least an Editor of the environment. Maintainers
are checked against the environment's members when they are set (the API asks the Admin UI, signed, as for
mentions in review notes). A bare write key counts as the environment's Admin, as elsewhere.

## Two-stage review

`POST /v2/admin/docs/review-workflow/` installs a workflow definition, "Documentation review", with two stages:
**Content review** (Editors and above) and **Technical review** (Admins and above, the final stage). It uses the
existing workflow engine: a doc page is sent for review like any page, reviewers leave review notes (spec 071),
and the engine's rules on who may act apply. Installing it twice changes nothing.

## Admin API

| Route | Role |
|---|---|
| `GET /v2/admin/docs/` | Viewer |
| `POST /v2/admin/docs/` | Admin |
| `GET` / `PATCH` / `DELETE /v2/admin/docs/{workspace}/` | Viewer / Admin / Admin (delete: only an empty workspace) |
| `POST /v2/admin/docs/{workspace}/versions/` | Maintainer |
| `PATCH` / `DELETE /v2/admin/docs/{workspace}/versions/{label}/` | Maintainer |
| `POST /v2/admin/docs/{workspace}/versions/{label}/make-latest/` | Maintainer |
| `GET /v2/admin/docs/{workspace}/versions/{label}/pages/` | Viewer |
| `POST /v2/admin/docs/{workspace}/versions/{label}/pages/` | Editor |
| `PATCH` / `DELETE /v2/admin/docs/{workspace}/versions/{label}/pages/{slug}/` | Editor |
| `POST /v2/admin/docs/review-workflow/` | Admin |

Everything is done through these routes; the Admin UI (**Content → Docs**) calls them, and edits a page's text in
the ordinary page editor.

## API coverage

Everything this spec delivers is done with a key, without the Admin UI:

| Capability | With a key |
|---|---|
| Create, change, delete a workspace; set maintainers, locales, URL pattern | `POST` / `PATCH` / `DELETE /v2/admin/docs/…` |
| Create a version as a copy, or empty | `POST /v2/admin/docs/{workspace}/versions/` (`copy_from`) |
| Publish, archive, rename a version; mark it indexable; delete a draft version | `PATCH` / `DELETE …/versions/{label}/` |
| Switch the latest version | `POST …/versions/{label}/make-latest/` |
| Create, edit, publish, move, re-parent, rename, delete a doc page | `POST` / `PATCH` / `DELETE …/versions/{label}/pages/…` |
| History, scheduling, review, review notes on a doc page | the content routes, with the `id` the pages list gives |
| Install the two-stage review | `POST /v2/admin/docs/review-workflow/` |
| Read workspaces, trees and pages; drafts | `GET /v2/docs/…` (read key; `preview=1` with a write key) |
| Move docs between environments | export and import of packages |

`api/tests/db/docs.db.test.ts` and `e2e/fresh-install/075-docs.mjs` drive each of these through the API alone.

## Notes from the build

- **Decision (agent):** a public page under a members-only or draft page is not delivered: not in the tree, not
  found by its path, not in the sitemap or `llms.txt`. A page is reached through its parents, and its address
  has their names in it.
- **Decision (agent):** deleting a page moves the pages under it up to where it was (whichever route deleted
  it), so nothing is orphaned. Deleting a draft version sends its pages to the trash and removes their place.
- **Decision (agent):** the ordinary page routes refuse to rename a doc page; renaming goes through the docs
  route, which changes the generated page slug with it. No redirect is made for a rename (a doc page's address
  is in the site's hands, by URL pattern).
- **Decision (agent):** the latest version cannot be archived, set back to draft or deleted; another version is
  made the latest first. A version that was the latest stays published when another takes over.
- **Decision (agent):** on import a new doc page keeps the page slug it had when that is free in the target, so
  that the history, schedules and notes of a backup (which name pages by slug) still find it.
- **Decision (agent):** in a package import, workspaces and versions that exist are left as they are (name,
  status, latest); only missing ones are added, and a workspace takes its latest version from the package only
  when it has none.
- The page editor's read (`preview=1` on the page route) carries `doc` (workspace, version, slug, path) and an
  SEO block for the docs address, so the editor's search preview is right.

## Independent review

A separate agent that did not write the code reviewed the change before commit. It found no access across
environments and no leak through the docs routes. Its findings, all fixed before commit unless listed as a limit:

- **High.** The Admin UI's proxy had no rule for `admin/docs`, so only Admins could use the Docs screen (now:
  Viewers read, Editors reach page and version routes, Admins the rest; the API still decides maintainers).
  Every delivery read loaded each page's whole history with bodies (now: titles and summaries of one version per
  page, and the text of the one page asked for).
- **Medium.** A page written without a locale was stored as `en` whatever the default (now the workspace's, else
  the environment's, and checked). Imports took the tree on trust (loops, depth, a doc page with a page type,
  no latest among published versions, `docs` not a list) and a restore did not bring the structure back (now
  validated; replace mode rebuilds workspaces and versions and keeps maintainers). Moving a subtree was not
  depth-checked and two moves at once could make a loop (now one transaction under the workspace lock, counting
  what the page brings). Deleting a version was not atomic (now one transaction under the lock). A reference
  field could embed a doc page. An `indexable` older version still pointed its canonical at the latest. Placement
  was read for the whole environment for one page. After a copy there was no way on the screen to publish the
  pages (now per page and all at once, with a count).
- **Low, fixed.** A doc page was for a moment an ordinary page while being made (now one write); rename races
  answered 500; labels differing only in case could be made by renaming; an archived version's pages could be
  deleted; a URL pattern's variable was filled in once only; client types lacked a few fields; a stale answer
  could land on a newly chosen version in the screen.

### Known limits

- Publishing or archiving a version, switching the latest and renaming a label send no webhook of their own. A
  site that caches by webhook should revalidate its docs on a timer, or call its own hook after switching.
- Pages moved up when their parent is deleted keep their old order numbers, so they sort among their new
  siblings by those.
- Maintainers are held by email address. If an address is given to another person, that person maintains the
  workspace until the list is changed.
- The Docs screen covers workspaces, versions, the tree, maintainers and publishing. Renaming a version or a
  page, a workspace's name, URL pattern and locales are set through the API.
- "Publish all" on the screen, and a status change through the docs route, act on one locale (the default, or
  the one named). Other locales are published one at a time (`locale` on the page route, or the page editor).
- In a merge import, workspaces and versions that exist are left as they are; replace mode rebuilds them.

## Export, import, backups

Workspaces and versions travel in packages (`docs`), and each doc page carries its place (`doc`: workspace,
version, slug, parent, order). Maintainers are people and stay behind, as members do. A package made before this
has neither and imports as before.

## Clients

`@loomwork-cms/client`: `docs.workspaces()`, `docs.workspace(key)`, `docs.tree(workspace, version)`,
`docs.page(workspace, version, path)` and `docs.pageOrNull(…)`. `Loomwork.Client`: the same four. The starters do
not render docs; the docs page shows how in a few lines.

## Tests

Latest switching (exactly one, also when two requests race), version copy (content, tree, drafts, access, SEO),
delivery by label and by `latest`, paths, canonical and `noindex` per version, sitemap output, the authorization
matrix (Viewer, Editor, maintainer, Admin, another environment), export and import, and that doc pages are in no
ordinary page route.
