# Deep dive 3: one package format for backup, export and import

**Status:** ready to publish after a technical review against `specs/implemented/050-content-export-import.md`.
**Audience:** developers and agencies who move content between environments, servers and projects.
**Length target:** 1,200 to 1,600 words.
**Angle:** backup, migration and "copy this page to production" are the same problem, so they should use the same file.

## Outline

1. **Three jobs, one problem.** Backups, environment promotion and migrations.
2. **What's in a package.** Content plus everything it depends on.
3. **Slugs, not IDs.** Why packages import into any environment.
4. **Full, selective, per item.** And dependencies pulled in automatically.
5. **Media.** Inline or by reference; re-uploaded and rewritten on import.
6. **Importing safely.** Dry run, three modes, one transaction.
7. **Stored backups.** Create, download, restore, delete.
8. **Recipes.** Promote a page; clone a site; restore yesterday.

## Draft

### Three jobs that are really one

Back up production before a big change. Copy a finished landing page from Staging to
Production. Move a client's whole site to a new server. These usually need three different
tools. In Loomwork they use one file format, the **Loomwork package**, so anything you can
back up you can also move, and anything you export you can restore.

### What's in a package

A package is a versioned JSON document. It holds the content you asked for and everything
that content depends on:

- page types and collection schemas,
- pages, posts and collection items, with their versions,
- authors, categories and tags,
- media, either inline (base64) or by reference.

### Slugs, not IDs

Content in a package refers to other content by **slug or key**, not by database ID. A
post points to its author's slug; a page points to its page type's key. That's why a
package exported from Staging imports cleanly into Production, or into a different install
entirely, even though every internal ID is different. Collection item references are
remapped on import.

### Full, selective or one item

- **Everything:** a whole environment.
- **A selection:** specific pages, posts, collection items or media, or whole kinds
  ("all collections").
- **One item:** the **Export** button in the page, post and collection item editors.

Dependencies come along automatically. Export one blog post and you get its author,
categories, tags and the images used in its body.

### Media

With media inline, the package is self-contained. With media by reference, it's smaller
and keeps the original URLs. On import, inline media is **re-uploaded to the target's
storage**, and **every URL in the content is rewritten** to point at the new copies. A
package from a laptop running the local emulator imports into a server using S3-compatible
storage, and the images follow.

### Importing safely

- **Dry run** first: you get the same report as a real import (created, updated, skipped,
  deleted, warnings) and nothing is written.
- **Three modes:** *merge* updates what exists and adds what's new; *add only* skips
  anything that already exists; *replace* makes the target match the package.
- **One transaction:** if any database write fails, nothing is written.

### Stored backups

In the admin, **Settings → Backups & transfer** lists an environment's backups. Create one
(with or without media), download it, restore it with a preview, or delete it. Backups are
gzipped and kept in the content database, not in public storage.

### Recipes

1. **Promote one page.** In Staging, open the page and click **Export**. In Production,
   import it with **merge**, after a dry run.
2. **Clone a site for a new client.** Export everything from one tenant's Production and
   import it into the new tenant's Development with **replace**.
3. **Restore yesterday.** Settings → Backups & transfer → pick the backup → restore, which
   replaces the environment's content by default.

[[OWNER: add a screenshot of the Backups & transfer page after the rebrand re-capture.]]
