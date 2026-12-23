---
title: Editing together
description: What happens when two people open the same item. A save never overwrites a newer one in silence, and editors see who else is there.
updated: 2026-12-19
---

Two people open the same page. Each changes something different. Without protection the second save wins, and the first person's work is gone without a word. Loomwork stops that in three ways.

## A save never overwrites a newer one in silence

Every save from the Admin UI says which version it started from. If someone saved in between, the save is **refused** and nothing is written. The editor says who saved and when, and shows the fields that differ, theirs beside yours. Then you choose:

- **Keep mine.** Your text is saved as the newest version. Theirs stays in the version history.
- **Use theirs.** Their version is loaded. Your unsaved changes are dropped.
- **Keep editing.** Close the dialog and carry on. Nothing is saved until you choose one of the two.

This also covers autosave, Publish and Unpublish, and it needs no live connection: it works when everything below is unavailable.

## Saved is not published

Opening an item changes nothing. The editor saves only after you change something, and a save that is identical to what is live records no draft.

Saving a change to a page that is live does not change your site. The change waits as a draft, and the editor says **Unpublished changes**. While it waits:

- The editor shows which fields differ from what is on the site, the live value beside your draft.
- **Publish changes** puts the draft on the site.
- **Discard changes** goes back to what is live. Nothing is deleted: the discarded draft stays in the version history.
- The content lists mark such items, and "Unpublished changes" is one of the status filters, so a draft someone forgot is easy to find.

With the API: `POST /v2/content/{type}/{id}/draft/discard/` (Editor role), and an editor's list (`preview=1`) carries `has_unpublished_changes` on each item.

## Who else is here

An open editor shows who else has the item open ("Robin is also here"), and tells you at once when someone saves a newer version, with a button to load it.

## One person edits at a time

The first person to open an item holds its **edit lock**. Others see "Ada is editing this page" and a read-only editor. An Editor or above can **Take over**: the lock moves, the previous holder is told and their editor turns read-only. Taking over is recorded in the [audit log](/docs/audit-log/).

The lock is released when its holder closes the editor, and expires by itself thirty seconds after their browser stops answering. A Viewer is shown who is editing and cannot take over. While someone else is editing you can still look around: both tabs open, and nothing in them can be changed or deleted.

The lock is a courtesy between people, not a wall. A script with an API key is not stopped by it. What protects text is the version check above.

## The content model

**Settings → Content model** works the same way for a page type, a collection and a component: who else has it open is shown, the first to open it edits and the others read, and a save by one is told to the others at once. Here only Admins and Owners take the lock or take it over, since only they change the model; Editors and Viewers see who is there. A change made to an older version is refused with `409 STALE_MODEL`, with or without the lock. With the API, the five presence routes below are also at `/v2/admin/page-types/{id}/presence/`, `/v2/admin/collections/{id}/presence/` and `/v2/admin/components/{key}/presence/` (take over: Admin role), and their `saved` event carries `version` and `saved_by`.

## With the API

Read an item with a write key and `preview=1`. The answer has `version`, `version_saved_at` and `version_saved_by` (on collection items, under `meta`; on doc pages, where `version` is the documentation's version, they are `text_version`, `text_saved_at` and `text_saved_by`).

Send that number back as `base_version` when you save:

```bash
curl -X PATCH "$API/v2/pages/landing/about/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{ "fields": { "headline": "New headline" }, "base_version": 7 }'
```

- Saved: `202` with the new `version`. Use it as the base of your next save.
- Someone saved first: `409` with `code: "STALE_DRAFT"` and `details`: `current_version`, `saved_at`, `saved_by` and `changed_fields` (names only). Nothing was written or changed: the item is not unpublished, renamed or restricted by a refused save. Read the item again, merge, and save with the new base.

Of several saves sent at once from the same version, exactly one is written.

`base_version` is optional. A save without it is written over whatever is there, as before, so existing integrations keep working. Send it whenever a person's edits are behind the save. It works on pages, posts, collection items and [doc pages](/docs/versioned-docs/), with `PATCH` and `PUT`. Versions are per locale: a save in German is checked against the newest German version.

Presence and the lock are routes too:

| Route | What it does |
|---|---|
| `POST /v2/content/{type}/{id}/presence/` | Heartbeat, every 10 seconds: `{ "session": "…", "editing": true }`. Answers with who is present and who holds the lock |
| `GET /v2/content/{type}/{id}/presence/` | Who is present |
| `GET /v2/content/{type}/{id}/presence/stream/?session=…` | Server-sent events: `state`, `saved`, `lock`, `closed` |
| `DELETE /v2/content/{type}/{id}/presence/?session=…` | Leave |
| `POST /v2/content/{type}/{id}/presence/take-over/` | Take the lock (Editor role) |

`type` is `page`, `post` or `collection_item`; `id` is the item's id (`GET /v2/admin/content-items/` finds it). A session id is made by the client (8 to 64 letters, digits, `-` or `_`) and belongs to whoever made it.

## When presence is not available

Presence is kept in Valkey. If it cannot be reached, the presence routes answer `503 PRESENCE_UNAVAILABLE`, the banner does not appear, and editing goes on. Saves are still checked against newer versions.

## Limits

- One lock per item, not per language. Two people translating different languages of one item see each other and can take over back and forth; their saves do not conflict.
- An item shows at most 20 sessions at once.
- A change that writes no new version (visitor access, a new address) is not checked against `base_version`.
- Who saved a version is recorded from now on; versions from before show no name. It is not carried in backups.
