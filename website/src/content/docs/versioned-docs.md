---
title: Versioned docs
description: Keep documentation in versions, with a tree of pages per version, a latest alias, and older versions kept out of search results.
updated: 2026-12-23
---

Product documentation changes with the product, and people on an older release still need the pages that match it. A **documentation workspace** keeps one set of docs in **versions**. Each version has its own tree of pages. One version is the **latest**.

## How it fits together

- A **workspace** is one set of documentation: a manual, an API reference. It has a key (`api`), a name, and a URL pattern that says where its pages live on your site (by default `/docs/{workspace}/{version}/{path}`).
- A **version** has a label (`2.0`, `2026-12`, `next`) and is a draft, published or archived. Exactly one published version is the latest. The first version you publish becomes the latest by itself; after that you choose when to switch.
- A **doc page** has a title, a body and a summary, a slug, a parent and an order. Its path is its parents' slugs and its own: `guides/install/linux`.

A doc page is a page like any other in every other way: drafts and publishing, version history, scheduling, review, review notes, localization, SEO fields, share cards and [members-only access](/docs/members-only-content/) all work on it. It is edited in the page editor.

## A new version starts as a copy

Creating a version copies the pages of another version (the latest, unless you choose) with their tree, their newest text in every locale, their access and their SEO fields. Every copy is a **draft**, and the new version is a draft too, so nothing changes on your site. Edit what changed, publish the pages (one at a time, or all that are waiting with one button), publish the version, then make it the latest. The copy is all or nothing.

## In the Admin UI

**Content → Docs.** Choose a workspace and a version to see its tree. Add pages, move them up and down, put them under another page, open one to edit it. The version's card has the actions that apply to it: publish, make latest, open to or hide from search engines, archive, delete (a draft version only; its pages go to the trash).

The latest version cannot be archived, unpublished or deleted. Make another version the latest first.

## Who can do what

| | Viewer | Editor | Maintainer | Admin |
|---|---|---|---|---|
| Read workspaces, versions and trees | ✓ | ✓ | ✓ | ✓ |
| Create, edit, move and delete doc pages | | ✓ | ✓ | ✓ |
| Create a version, publish, archive, make latest, rename, delete a draft version | | | ✓ | ✓ |
| Create and delete workspaces; set maintainers, locales and the URL pattern | | | | ✓ |

A **maintainer** is an Editor named on the workspace. An Admin sets the list; everyone on it must be a member of the environment who can edit content.

## Reading docs from your site

With a read key:

```bash
# Workspaces and their published versions
curl -H "Authorization: Bearer $LOOMWORK_READ_KEY" "$API/v2/docs/"

# The tree of the latest version
curl -H "Authorization: Bearer $LOOMWORK_READ_KEY" "$API/v2/docs/api/latest/"

# One page, by its path
curl -H "Authorization: Bearer $LOOMWORK_READ_KEY" "$API/v2/docs/api/2.0/guides/install/linux/"
```

`latest` in place of a label always means the latest version. A page answers with its `fields`, `breadcrumbs`, `previous` and `next`, the `version` it is in, and `latest`: the label of the latest version and this page's path there (or `null` when the latest version has no such page), which is what a "you are reading an older version" notice needs. Drafts are read with a write key and `preview=1`.

With the JavaScript client, a docs route in a site is a few lines:

```ts
import { createClient } from '@loomwork-cms/client';

const cms = createClient({ baseUrl: process.env.LOOMWORK_API_URL!, token: process.env.LOOMWORK_READ_KEY! });

// /docs/[workspace]/[version]/[...path]
export async function loadDoc(workspace: string, version: string, path: string[]) {
  const [tree, page] = await Promise.all([cms.docs.tree(workspace, version), cms.docs.pageOrNull(workspace, version, path)]);
  if (!page) return null; // 404
  return { tree, page };
}
```

`cms.docs.workspaces()` and `cms.docs.workspace(key)` list versions for a version switcher. The .NET client has the same calls (`client.Docs.TreeAsync`, `PageAsync`, `PageOrNullAsync`). For a signed-in visitor, use `cms.withVisitor(claims).docs…` so members-only pages are included for them.

## Search engines

- A page of the **latest** version is indexed, and is its own canonical URL.
- A page of an **older** version is `noindex` and its canonical URL is the same page in the latest version (when the latest has one). Readers who land on an old page still can; search results lead to the current one.
- Mark an older version **open to search engines** when it should be found in its own right (a long-term-support release, say). Its pages are then indexed, are their own canonical URL, and are in the sitemap.
- The sitemap and `llms.txt` list the latest version's published pages at their docs addresses. Draft and archived versions are on no list. A page under a draft or members-only page is on no list either.

The page's `seo` block already holds all of this (`canonical`, `robots`), so a site that renders `seo` as it does for other content needs nothing extra.

## Two-stage review

**Install the documentation review** on the Docs screen (or `POST /v2/admin/docs/review-workflow/`) adds a workflow with two stages: a content review, then a technical review. Send a doc page for review from its editor, like any page. Reviewers leave [review notes](/docs/workflow-scheduling/).

## Everything through the API

Everything the Docs screen does goes through `/v2/admin/docs/` with a write key:

| Route | What it does |
|---|---|
| `GET` / `POST /v2/admin/docs/` | List workspaces; create one (`key`, `name`, `maintainers`, `url_pattern`) |
| `GET` / `PATCH` / `DELETE /v2/admin/docs/{workspace}/` | Read, change, delete (only when it has no versions) |
| `POST /v2/admin/docs/{workspace}/versions/` | Create a version (`label`, `copy_from`: a label, `latest` or `null`) |
| `PATCH` / `DELETE /v2/admin/docs/{workspace}/versions/{label}/` | Publish, archive, rename, `indexable`; delete a draft version |
| `POST /v2/admin/docs/{workspace}/versions/{label}/make-latest/` | Make a published version the latest |
| `GET` / `POST /v2/admin/docs/{workspace}/versions/{label}/pages/` | The pages with their ids; create a page (`slug`, `title`, `body`, `summary`, `parent`, `order`, `status`) |
| `PATCH` / `DELETE /v2/admin/docs/{workspace}/versions/{label}/pages/{slug}/` | Change text, status, slug, parent or order; move to the trash |

A page's `id` and `page_slug` from the pages list are what the other content routes take (history, scheduling, review, notes).

## Export and backups

Workspaces, versions and each page's place travel in [packages and backups](/docs/backups/). Maintainers are people, and stay behind like members do.

## Limits

- Pages nest six deep; a version holds 5,000 pages.
- A version cannot be called `latest`.
- Publishing a version, switching the latest and renaming a label send no webhook. If your site caches docs until a webhook arrives, revalidate them on a timer too.
- A page is written in the workspace's default locale (the environment's, unless the workspace has its own) when no `locale` is given. "Publish all" publishes that locale.
- Renaming a page changes its address. No redirect is made for it; add one under **Settings → Redirects** when a published page moves.
