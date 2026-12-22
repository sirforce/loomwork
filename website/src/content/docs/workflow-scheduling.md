---
title: Workflow, scheduling and versions
nav: Workflow and scheduling
description: Version history with compare and restore, scheduled publishing with time zones, recurring windows and embargoes, approval workflows and bulk operations.
updated: 2026-12-18
---

These features are API-first today. Admin UI screens for them are planned.

Routes take a content type (`page`, `post` or `collection_item`) and the item's id. To find an id:

```bash
curl "$LOOMWORK_API_URL/v2/admin/content-items/?type=page&slug=pricing" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"
# { "data": [{ "type": "page", "id": "…", "slug": "pricing", "page_type": "landing", "status": "draft", "trashed": false, … }], "meta": { "count": 1, … } }
```

`GET /v2/admin/content-items/` lists the items of one `type` with their ids, newest change first. Filter with `slug`, `page_type`, `collection` and `item` (a collection item's number), `status`, and `trashed=true` for what is in the trash. It needs a write key.

## Version history

Every save creates a version. You can list, read, compare and restore them:

| Route | Purpose |
|-------|---------|
| `GET /v2/content/{type}/{id}/versions/` | List versions (filter by `locale` and `status`) |
| `GET /v2/content/{type}/{id}/versions/{n}/` | One version |
| `GET /v2/content/{type}/{id}/versions/compare/?from=3&to=5` | Field-by-field differences |
| `POST /v2/content/{type}/{id}/versions/{n}/restore/` | Restore, as `draft` or `published` (write key) |

```bash
curl -X POST "$LOOMWORK_API_URL/v2/content/post/$POST_ID/versions/4/restore/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "restore_as": "draft", "change_summary": "Back to the approved wording" }'
```

Retention is configurable per tenant, by count or age. Published versions and the first version are kept, and a daily job removes the rest.

## Scheduling

Schedule publishing and unpublishing with full IANA time zone support:

```bash
curl -X POST "$LOOMWORK_API_URL/v2/content/page/$PAGE_ID/schedule/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "schedule_type": "one_time",
    "publish_at": "2027-01-05T09:00:00Z",
    "unpublish_at": "2027-02-01T09:00:00Z",
    "timezone": "Europe/London"
  }'
```

| `schedule_type` | Use it for |
|-----------------|------------|
| `one_time` | Go live at a time, and optionally come down at another |
| `recurring` | Windows that repeat: daily, weekly (weekdays, weekends), monthly or yearly (seasonal), with start and end dates and excluded dates |
| `embargo` | Content that must not appear before a moment, such as an announcement |

`GET` and `DELETE` on the same path read and cancel a schedule; `GET /v2/schedules/` lists upcoming schedules, filtered by content type, status and date range. The job worker applies schedules, so it must be running.

A schedule publishes an item that was never published as it is at that moment. An item that was published before goes live with the text that was published last: a newer draft stays a draft until you publish it.

## Approval workflow

A workflow is an ordered list of stages, for example Editorial → Legal → Final. An item is sent for review, moves through the stages as people approve it, and is **published when the last stage is approved**, the same way the editor publishes it: a published version, redirects and [webhook events](/docs/webhooks/) included.

Every workflow route needs a **write key**. Review state is unpublished information, so a read key never sees it. Through the Admin UI, the signed-in person and the role they hold in that environment are sent along (signed), and the API applies the roles below. A write key used on its own acts with Admin rights inside its environment.

| Route | Who | Purpose |
|-------|-----|---------|
| `GET /v2/workflows/`, `GET /v2/workflows/{id}/` | Viewer | The workflows of the environment |
| `POST /v2/workflows/`, `PATCH`, `DELETE /v2/workflows/{id}/` | Admin | Create, change or delete a workflow |
| `POST /v2/content/{type}/{id}/workflow/start/` | Editor | Send an item for review |
| `GET /v2/content/{type}/{id}/workflow/` | Viewer | Where the item is, what can be done, and its history |
| `POST /v2/content/{type}/{id}/workflow/action/` | Editor, and the stage's rules | `approve`, `reject`, `request_changes`, `submit` or `skip` |
| `POST /v2/content/{type}/{id}/workflow/reassign/` | Admin | Hand the item to a named person |
| `POST /v2/content/{type}/{id}/workflow/notify/` | Editor | Email people that the item is waiting: `{ "emails": [...], "message": "..." }` |
| `POST /v2/content/{type}/{id}/workflow/cancel/` | Whoever started it, or an Admin | Stop the review |
| `GET /v2/workflows/my-assignments/` | Viewer | What is waiting for the caller |

```bash
curl -X POST "$LOOMWORK_API_URL/v2/workflows/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{
    "name": "Editorial",
    "content_types": ["page", "post"],
    "is_default": true,
    "stages": [
      { "id": "editorial", "name": "Editorial review", "order": 1, "assignable_roles": ["EDITOR", "ADMIN"],
        "actions": [{ "action": "approve" }, { "action": "request_changes" }, { "action": "reject", "require_comment": true }] },
      { "id": "final", "name": "Final sign-off", "order": 2, "assignable_roles": ["OWNER"], "auto_assign_role": "OWNER",
        "actions": [{ "action": "approve" }, { "action": "reject" }], "is_final": true }
    ]
  }'

# Send a page for review, then approve the first stage
curl -X POST "$LOOMWORK_API_URL/v2/content/page/$PAGE_ID/workflow/start/" -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -d '{}'
curl -X POST "$LOOMWORK_API_URL/v2/content/page/$PAGE_ID/workflow/action/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "action": "approve", "stage_id": "editorial", "comment": "Reads well" }'
```

**Who may act at a stage.** Owners and Admins always. An Editor when the item is assigned to them, when the stage names them (`specific_assignees`, Admin UI user ids), or when the stage accepts their role (`assignable_roles`) and the item is not assigned to someone else. Viewers never. `skip` also needs a role in the stage's `skip_roles`.

**Assignment.** When an item enters a stage it waits for the one person the stage names, or for `auto_assign_role`, or for anyone the stage accepts.

**Changes requested.** `request_changes` returns the item to the person who started the review; its status reads `changes_requested` and the only way forward is for them (or an Admin) to `submit` it again, which sends it back to the stage that asked. A stage can instead name an earlier stage to return to (`next_stage_id`).

**Two people at once.** An action says which stage it is for: `stage_id`, required when a person acts (a write key on its own may leave it out and act wherever the item is). If someone else has already moved the item on, the action is refused with `409` and nothing changes.

**Edited during review.** An approval is refused with `409` (`CONTENT_CHANGED`) when the item was edited after it reached the stage, so nobody approves text they have not seen. Read it again and send `"acknowledge_changes": true`.

**If publishing fails.** The approval stands, the answer has `"published": false` and a `publish_error`, and the item is published from the editor as usual. An item has one review in progress at a time; a finished item can be sent for review again.

**Defaults.** A workflow marked `is_default` is the default for every kind of content it covers; making another workflow the default for any of those kinds replaces it.

**What cannot be undone by accident.** A workflow that has been used cannot be deleted, because that would delete review history: set `is_active` to `false`. A stage that items are waiting at cannot be removed.

Webhooks can subscribe to `workflow.started`, `workflow.stage_changed`, `workflow.approved`, `workflow.rejected`, `workflow.cancelled`, or `workflow.all`.

**Email.** Two mails are sent automatically: to the author when changes are requested, and to a person an Admin reassigns the item to. Reaching a stage emails nobody by itself, because the API has no addresses for a stage's people or roles; call `…/workflow/notify/` with the addresses (up to 20, one mail each). Through the Admin UI those must be members who hold Editor or higher in the environment. The mail is plain text: the item's title, the workflow and stage, who sent it and your message. An environment sends at most 100 review mails an hour. It needs email set up on the API (`RESEND_API_KEY`, `FORMS_FROM`); without it the notify route answers 400 and the automatic mail is skipped.

## Review notes

A review workflow carries one comment per step. **Review notes** are for everything else people say about a
draft: "the price is last year's", "is this the final headline?". Open an item in the Admin UI and choose
**Review**.

- A note has a **type** (Bug, Information, Suggestion, Question, Task or Other), plain text, and is about the
  whole item or one of its fields. People **reply**; Editors **resolve** and **reopen**; Admins delete. Everyone
  with access to the environment, Viewers included, reads notes and adds them, and edits their own.
- **Mention** a member of the environment to send them an email with the note and a link that opens it. Only
  members of that environment can be mentioned.
- The Review button shows how many notes are open, and open Bugs in red; content lists show open Bugs per item.
- When the field a note was on is taken out of its type, the note stays, on the whole item, and says where it
  was. Put the field back and the note is on it again.
- Notes are **never part of published content**: no delivery route returns them, and a read key cannot see them.
  Complete backups hold their text; who wrote them and who was mentioned are personal data and are only in an
  encrypted backup, restored where it was made (see [Backups](/docs/backups/)). Content export packages hold none.

With a write key (`$ID` is the item's id, from `GET /v2/admin/content-items/`):

```bash
# An item's notes, newest first, with replies. Filters: status=open|resolved, type=bug|..., locale=
curl -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/content/page/$ID/notes/"
# Add one, on a field, mentioning a member
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" \
  -d '{"type":"bug","body":"The price is last year\u0027s.","anchor":{"field":"fields.price"},"mentions":["kim@example.com"]}' \
  "$API/v2/content/page/$ID/notes/"
# Reply, resolve, reopen, delete
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" -H "Content-Type: application/json" -d '{"body":"Fixed."}' "$API/v2/content/page/$ID/notes/$NOTE/replies/"
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/content/page/$ID/notes/$NOTE/resolve/"
curl -X POST -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/content/page/$ID/notes/$NOTE/reopen/"
curl -X DELETE -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/content/page/$ID/notes/$NOTE/"
# Open notes and open bugs per item (for a list), and who can be mentioned
curl -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/admin/content-notes/summary/?type=page"
curl -H "Authorization: Bearer $LOOMWORK_WRITE_KEY" "$API/v2/admin/content-notes/mentionable/"
```

An anchor is `title`, `slug`, `body`, `summary` or `featured_image` for a post, and `fields.<key>` for pages and
collection items, with an optional `block` (a position in the list the field holds). A key on its own acts as an
Admin and is the author of what it writes. Mention mail needs email to be configured (`RESEND_API_KEY`,
`FORMS_FROM`) and the API to reach the Admin UI (`ADMIN_INTERNAL_URL` or `ADMIN_PUBLIC_URL`, and the shared
`PROVISIONING_SECRET`), which is how it learns who the members are; at most 100 mention emails go out per
environment per hour, and 10 to any one person. Webhooks: `note.created`, `note.resolved`. Hooks: `notes:note:after_create`,
`notes:note:after_resolve`.

## Bulk operations

One action on many items, run in the background by the job worker, with a result per item:

| `operation` | Does | Role |
|-------------|------|------|
| `publish`, `unpublish` | The same publish or unpublish as a single item | Editor |
| `delete` | Moves the items to the trash | **Admin** |
| `update_fields` | Merges `parameters.fields` into each item and saves a **draft**; what is published stays live. `parameters.publish: true` publishes; `parameters.locale` picks the language. Posts take `title`, `body`, `summary`, `featured_image`, `featured_image_alt`, `seo_title`, `meta_description` | Editor |
| `duplicate` | A new draft copy of each item (`<slug>-copy`) with every language's latest content and its search settings; the result's `item` names it | Editor |
| `move_locale` | Copies the latest content in `parameters.from_locale` into `parameters.to_locale` as a draft. The source stays | Editor |
| `export` | Collects the items; then `GET /v2/bulk/{id}/download/` returns them as a package | **Admin** |
| `hard_delete` | Removes items for good, with their versions. Only items **already in the trash**, and only with `parameters.confirm: true` | **Admin** |
| `add_tags`, `remove_tags`, `add_categories`, `change_author` | Posts only. `parameters`: `tags` or `categories` (slugs), `author_id` | Editor |
| `workflow_submit` | Sends each item for review (`parameters.workflow_id` optional) | Editor |

```bash
curl -X POST "$LOOMWORK_API_URL/v2/bulk/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "operation": "publish", "content_type": "page", "content_ids": ["'$PAGE_A'", "'$PAGE_B'"] }'
# 202, with the operation's id. Then:
curl "$LOOMWORK_API_URL/v2/bulk/$BULK_ID/" -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"
```

`GET /v2/bulk/` lists operations; `GET /v2/bulk/{id}/` adds `results`, one entry per item (`success`, or `failed` with the reason). The status ends as `completed`, `partially_completed`, `failed` or `cancelled`. `POST /v2/bulk/{id}/cancel/` stops before the next item (whoever started it, or an Admin); items already done stay done. An operation takes up to 100 items (50 for `delete`), and an id that is not in the environment simply fails as "not found".

Up to 100 items per operation (50 for `duplicate`, 25 for `hard_delete`). A parameter the operation does not take is refused.

**Deleting for good takes two steps.** `delete` moves items to the trash; `hard_delete` removes what is in the trash, and cannot be undone. `GET /v2/admin/content-items/?type=page&trashed=true` lists the trash. Putting an item back from the trash is not available yet.

All routes need a write key. The job worker must be running. The API reference (`/docs`) has the fields of every request and reply.
