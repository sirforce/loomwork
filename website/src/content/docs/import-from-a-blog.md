---
title: Import from a blog
description: Bring posts, pages, authors, categories, tags, images and old addresses in from a blog export file. A report first; nothing changes until you start.
updated: 2026-12-19
---

Moving a site to Loomwork should not mean copying posts by hand. If your current site is a blog with an **export** tool that writes an XML file (RSS with export extensions, the format most blogs can produce), Loomwork can read that file and bring the site in.

You always get a **report first**. Nothing is written until you start the import.

## What comes across

| In the export | In Loomwork |
|---|---|
| Posts | Posts: title, text, summary, author, categories, tags, featured image |
| Pages | Single pages with the fields `title`, `body`, `summary` and `featured_image`. A page under another page gets both names in its slug: `team` under `about` becomes `about-team` |
| Categories and tags | Categories and tags, matched by slug to ones you already have |
| Authors | Matched to authors you have (by email, then by slug), or added. You can choose per author before you start |
| Images and files | Media, fetched from the old site. Their addresses in your text are replaced, sized variants included |
| Old addresses | **Redirects** from the address each post and page had to its new one |
| Comments | Not imported. They are counted in the report |
| Menus, revisions, other kinds of entry | Not imported. Counted by kind |
| Items in the old site's trash | Not imported |

## How to do it

1. On the old site, use its export tool and choose **all content**. You get one `.xml` file.
2. In the Admin UI, open **Settings → Import** and choose the file (up to 100 MB).
3. Read the report: how many of each kind, what will be left out and why, which addresses are already in use here and what they become, which authors match.
4. Choose how:
   - **Drafts or published.** By default everything arrives as a draft, so you can look before anything is live. Or publish what was published on the old site, with its original dates.
   - **Authors.** For each author, add them or use one you have.
   - **Media** and **redirects** can each be left out.
5. **Start the import.** It runs in the background; the page shows how far it is. You can cancel, and carry on later.
6. When it is done, the page lists anything that was skipped or failed, with the reason.

Only Admins and Owners can import.

## Good to know

- **Importing the same site again updates, it does not duplicate.** Every imported post, page and file remembers what it was on the old site (also in a copy or a backup of the environment). Export again later and import again: what changed is updated, what did not is left untouched. **Nothing that is live changes:** a change to something you have published waits as a draft on top of it, and its author, categories and tags stay as they are here. Something you moved to the trash here is brought in again as new.
- **Passwords and private posts.** A post that had a password, or was private, arrives as a draft, whatever you chose. The password itself is not read.
- **Text is cleaned.** Scripts, styles, forms, frames and embedded players are removed, and only ordinary links (`http`, `https`, `mailto`, `tel`) are kept. The report says how many embeds were removed.
- **Shortcodes.** An image caption written as a shortcode becomes a proper figure with a caption. Any other shortcode (`[gallery]`, a plugin's own) stays in the text as it was written, and the report lists them with counts so you can find and replace them.
- **Media is fetched only from the old site itself**, the host the export names (which has to be a public site name, not an address). Files on other hosts are listed and left where they are. The old site has to be reachable while the import runs. Limits are those of any upload (10 MB an image, 25 MB a document, 100 MB a video), at most 5,000 files and 2 GB an import; import again to fetch what was left. Imports run one at a time on a server, so a large one makes others wait.
- **Addresses.** A slug that is already in use here by other content gets a number (`about-2`); the report says which. An old address that is only a query (`/?p=12`) cannot be redirected.
- **Redirects never take anything over.** No redirect is made from an address that other content here has, or over a redirect that is already there (yours wins). The report lists the redirects it would make; a redirect is made for drafts too, so the old address already works on the day you publish.
- **Long posts.** A post or page of more than 100,000 characters cannot be imported; the report names it.
- **Large sites.** If the export is over 100 MB, export in parts (by date or by author) and import each part. Re-imports are safe.
- **Hooks and webhooks** fire for every imported item, as for any other write. A [gate](/docs/hooks/) can refuse an item, which is then reported as failed with the gate's message.
- **What is kept.** The file is read and not stored. Until an import finishes, what it read (text of drafts and private posts included, and authors' addresses) is held for it; that is cleared when it finishes. An import you never start, cancel or that stops is deleted after 7 days; a finished report after 30. At most five imports can wait to be started. Deleting an import never touches the content it brought in.
- **If an import stops** (a server restart in the middle), it says so; **Carry on** continues where it was, without making anything twice.

## With the API

Everything the page does is an API call (write key; the calls need the Admin role when made for a person).

```bash
# 1. Upload: the file is the request body. The answer is the import, with its report
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/xml" \
  --data-binary @export.xml "$API/v2/admin/imports/blog/?filename=export.xml"

# 2. Start, with your choices
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{"status":"keep","media":true,"redirects":true,"authors":{"old-login":"existing-author-slug","other-login":null}}' \
  "$API/v2/admin/imports/$ID/start/"

# 3. Progress and the final report
curl -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/admin/imports/$ID/"
curl -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/admin/imports/$ID/items/?status=failed"
```

| Route | |
|---|---|
| `POST /v2/admin/imports/blog/` | Upload a file, get the report. `422` when the file is not an export, is not well-formed XML, or has a document type declaration; `413` over 100 MB |
| `GET /v2/admin/imports/` | Imports, newest first |
| `GET /v2/admin/imports/{id}/` | The report, and progress once started (`status`: `ready`, `queued`, `running`, `completed`, `cancelled`, `failed`) |
| `GET /v2/admin/imports/{id}/items/` | What became of each item; filter by `kind` and `status` |
| `POST /v2/admin/imports/{id}/start/` | Start (also after a cancel or a stop). `status` is `draft` (default) or `keep`; `media` and `redirects` default to `true`; `authors` maps a login to an author's slug here, or to `null` to add them as new |
| `POST /v2/admin/imports/{id}/cancel/` | Stop after the item in hand |
| `DELETE /v2/admin/imports/{id}/` | Delete an import that is not running |

## How the file is read

The export is someone else's document, and is treated as one:

- It is read as a stream, never held whole and never written to storage.
- A document type declaration (`<!DOCTYPE …>`) ends the read. There are no entity declarations, so nothing in the file can make the reader expand text without end or fetch anything.
- Sizes are bounded before the reader sees them: a single tag (its attributes included), a comment, a run of text, the nesting depth, the number of entries, and each field that is kept.
- Content is created through the same checks as any other write.
