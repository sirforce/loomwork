---
paths:
  - "api/src/modules/{docs,pages}/**"
  - "admin/src/lib/docs.ts"
  - "admin/src/app/**/content/docs/**"
---

# Versioned documentation (spec 075)

Workspaces → versions → a tree of doc pages. `api/src/modules/docs/`; Admin UI **Content → Docs**
(`admin/src/app/(dashboard)/content/docs/page.tsx`, `admin/src/lib/docs.ts`).

- A **doc page is a `Page`** with `docVersionId`, `docSlug`, `docParentId`, `docOrder` and no page type. Its
  `slug` is generated (`generatedPageSlug`: `doc-<version id tail>-<doc slug>`) and nobody types it. Fields are
  `title`, `body`, `summary`. Everything keyed by page id or page slug (history, schedules, workflow, notes, share
  cards, the page editor) works unchanged.
- **Doc pages are in no ordinary page route**: `PagesService.list` and `search` always filter
  `docVersionId: null`, and `get` does unless it is a preview read (the editor). Keep that filter in any new
  page listing. The page routes refuse to rename one.
- **Exactly one latest per workspace**: `makeLatest` and `updateVersion` take `SELECT … FOR UPDATE` on the
  workspace row inside a transaction, and the partial unique index `DocVersion_one_latest_per_workspace` backs
  it. The latest version cannot be archived, unpublished or deleted.
- **A new version copies** the source's pages directly with Prisma in one transaction (not through the page
  service: the copy must be all or nothing), as drafts, then sends `page` created events.
- `places.ts` (pure): `placePages` builds the tree and paths; a page whose parent is not among the rows is left
  out with everything under it. `doc-places.ts`: `docPlaces(organizationId)` gives every doc page's site address,
  `noindex`, canonical and whether anyone can reach it. `collectEntries` (sitemap, llms.txt, SEO audit) and the
  page editor's read use it. **A page under a restricted or draft page is not `delivered`.**
- Delivery `/v2/docs/…` goes through `visibleTo` and `hideRestrictedReferencesIn`; its routes are in the leak
  sweep (`api/tests/db/visitor-access-leaks.db.test.ts`).
- Roles: `maintains(actor, workspace)` in `docs.service.ts`. Maintainers are emails checked with `membersOf`
  when they are set (503 when the Admin UI cannot be asked).
- Packages: `docs` (workspaces and versions) and `doc` on each page; imported before pages, parents set after.
