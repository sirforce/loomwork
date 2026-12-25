---
paths:
  - "api/src/modules/versions/**"
  - "admin/src/lib/content-history.ts"
  - "admin/src/components/content/history-panel.tsx"
  - "admin/src/components/content/editor-history.tsx"
  - "admin/src/components/seo/editor-tabs.tsx"
---

# Content history (spec 083, step 1)

Design, decisions and the open steps (scheduling, preview links): `specs/implemented/083-content-history-scheduling-previews.md`.
Public description: `website/src/content/docs/workflow-scheduling.md`, "Version history".

- **A restore is a save** (`VersionsService.restoreVersion`): inside `guarded()`, the newest version is read, checked
  with `assertFresh` against `base_version`, and gives the new version its number, all from the same row. Keep it that
  way (`.claude/rules/editing-together.md`). The row (`status`, `publishedAt`) changes after the version is written.
- The route, not the service, tells the world: `announceSaved` (presence), `emitContentEvent` (webhooks and share
  cards) and the audit metadata (`restored_version`, `new_version`, `restore_as`, `changed_fields`: names only).
  Anything else that writes versions outside the three content services must do the same three things.
- `status` of a version is how it came about (`RESTORED` stays `RESTORED` when it is live). What a site is shown is
  `live` (the newest non-draft version of the locale while the item is published); whether it waits is `is_draft`.
  Screens use those two, never `status`, to say what is on the site.
- `publishedAt` is only ever filled in by a restore, never replaced: it is a post's date on the site.
- Versions name people (`saved_by`): the three `GET` routes have maskers in `api/src/shared/privacy/plugin.ts`
  (`maskVersionSavedBy`), which never touch `data`. A new response that names who saved needs one too.
- The Admin proxy reads `content/{type}/{id}/versions…` with the write key (`cmsNeedsWriteKey`); the API refuses a
  read key. The role is the table's: `GET` Viewer, `POST` Editor; the API checks Editor again (`actorWith`).
- Admin UI: values are put into words by `linesOf` (`admin/src/lib/content-history.ts`), never shown as JSON. A new
  field type needs a case there and in its test. Lines carry `ctx` and `key` so that a comparison matches rows by
  their content, not their position.
- The History tab restores with the newest version **its list showed** as `base_version`, and is switched off while
  the editor has anything unsaved or does not hold the edit lock (`restoreBlockedBy`). After a restore the editor
  reads the item again (`guard.loaded` gets the new version through that read).
- **`locale` left out means `en`** on the versions routes, exactly as on the page, post and collection routes (their
  schemas default it to `en`; the services' `?? default_locale` is never reached through a route). The editors send
  none, so they read, write and show the history of `en`, also where the environment's default language is another.
  Do not change one of the two without the other. Histories are per locale.
- A restore that publishes is **one transaction** (`prisma.$transaction` inside `guarded()`): the version, what it
  supersedes and the item's row. The helpers take the transaction as their last argument; do not write with the
  global `prisma` inside it. It asks the publish gate with the fields **and** `seo`, checks the other languages when
  the item is not live (`assertOtherLocalesFit`), and calls `afterContent(…, ['publish'])`. A draft restore runs no
  hooks, on purpose.
- The daily clean-up (`api/src/jobs/version-cleanup/`) never removes the newest version that is not a draft: that is
  what a site is shown, and after a restore its status is `RESTORED`, not `PUBLISHED`.
- Markup in content is read in **one pass** (`richLines`, `hasMarkup`). No `<[^>]*>`-style pattern on content: such
  patterns take quadratic time on text with many `<` and no `>` (a test holds them under a second for 100,000
  characters).
- In a comparison the older version is on the left whichever way the two were chosen (`lo`/`hi`); lines are marked
  by a sign, a word for screen readers and a border, never by colour alone.
