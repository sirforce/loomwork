---
title: Workflow, scheduling and versions
nav: Workflow and scheduling
description: Version history with compare and restore, scheduled publishing and unpublishing with time zones, approval workflows and bulk operations.
updated: 2026-12-24
---

Version history and scheduling have screens in the Admin UI: the **History** tab and the **Schedule** card of every page, post and collection item, and **Content → Scheduled**. Approval workflows and bulk operations are API-first today; Admin UI screens for them are planned.

Routes take a content type (`page`, `post` or `collection_item`) and the item's id. To find an id:

```bash
curl "$LOOMWORK_API_URL/v2/admin/content-items/?type=page&slug=pricing" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"
# { "data": [{ "type": "page", "id": "…", "slug": "pricing", "page_type": "landing", "status": "draft", "trashed": false, … }], "meta": { "count": 1, … } }
```

`GET /v2/admin/content-items/` lists the items of one `type` with their ids, newest change first. Filter with `slug`, `page_type`, `collection` and `item` (a collection item's number), `status`, and `trashed=true` for what is in the trash. It needs a write key.

## Version history

Every save that changes something creates a version, per language. Nothing overwrites an earlier one.

### The History tab

Open a page, a post or a collection item in the Admin UI and choose **History**, beside Content and SEO.

**The list** shows the versions, newest first, twenty at a time (**Show older versions** brings the next twenty, and a line says how many are shown of how many). Each version has:

- its number, and what it is to your site: **On the site**; **Draft** for the newest version when it is not published; **Earlier draft** for drafts under it; **Was on the site** for versions that were published once;
- when it was saved and by whom. Versions saved in the same minute show their seconds;
- what it changed, against the version before it, by the names of the fields ("Changed from version 4: Body, Price"). A version that was made by a restore or by discarding a draft says so. The first version says **First version**.

**View** shows one version in full, field by field. **Compare with newest** shows what differs between that version and the newest one; the two lists at the top of the comparison let you choose any two of the versions that are loaded (load older ones first to compare them). The older version is always on the left.

Values are shown as you would read them: rich text by paragraph, a date as a date, a file by its name with a thumbnail, a reference by the title of what it points at, rows and sections with their own fields. In a comparison, a line that only one version has is marked with **−** or **+** and a bar at its side, and where a line was reworded the words that differ are underlined. Long stretches that both versions have are folded away. A field that is no longer in the content model is still shown, and says so.

**Restore** puts an older version's content on top as a new version. Nothing is deleted, so a restore can itself be undone. You can restore from the list, from a version you are viewing, or from the older side of a comparison. You choose:

| Choice | What happens |
|--------|--------------|
| **Restore as a draft** (the default) | Your site does not change. The restored content becomes the newest draft in the editor, to edit and publish when it is ready. |
| **Restore and publish** | Your site changes straight away. Outside Development you tick a box to confirm. |

Before you confirm, the dialog says:

- what happens to your site, and which version is on it now;
- which fields change: compared with the newest version for a draft, with what is on the site for a publish;
- that the draft you have now is replaced in the editor (it stays in the history, and you can restore it), when there is one;
- that the SEO fields saved with the version come back with it;
- what does not change: the address (slug), [who may read it](/docs/members-only-content/), and for a post its author, categories and tags. These are not part of a version.

Afterwards the editor shows the restored content in the Content tab, and a line above it says what was done.

**When Restore is switched off.** A restore is a save, so it waits for the editor's own. The button stays where it is and a line says why:

- your changes are still being saved (it comes back as soon as they are);
- your last change could not be saved;
- someone else is editing the item (take over editing first: [editing together](/docs/editing-together/));
- a newer version was saved while you were editing, and you have not yet chosen what to keep.

If someone saves a newer version while the dialog is open, nothing is restored and the dialog says who saved. A restore that publishes passes the same checks as **Publish**: the content must fit its type, in every language when the item is not on the site yet, and a publish [hook](/docs/hooks/) can refuse it and hears of it afterwards. A restore as a draft runs no hooks: it copies what was saved before and changes nothing that is public. Your site's [webhooks](/docs/webhooks/) are told as for any other save.

Viewers can read and compare the history; Editors, Admins and Owners can restore. Every restore is in the [audit log](/docs/audit-log/) as `content.version.restored`, with the version numbers and the names of the fields that changed, never their content.

**How many versions there are.** The editor saves a few seconds after you stop typing, and each of those saves that changed something is a version of its own; a save that changed nothing adds none. A long editing session therefore adds many drafts. Unless you change the retention setting, the daily clean-up keeps the newest 50 versions of each item in each language, plus the first version, the version that is on your site and any version still marked as published. Older drafts beyond that are removed for good, and so are versions that were on the site once and have since been replaced.

### The routes

A write key is needed for all of them: versions include drafts.

| Route | Purpose |
|-------|---------|
| `GET /v2/content/{type}/{id}/versions/` | List versions (filter by `locale` and `status`) |
| `GET /v2/content/{type}/{id}/versions/{n}/` | One version: its fields in `data`, its SEO fields in `seo` |
| `GET /v2/content/{type}/{id}/versions/compare/?from=3&to=5` | Field-by-field differences; SEO fields as `seo.<name>` |
| `POST /v2/content/{type}/{id}/versions/{n}/restore/` | Restore, as `draft` or `published` |

Each version says `saved_by` (`{ "type": "person", "name": "ada@example.com" }`, an API key by its prefix, or `null` for old versions), `is_draft`, and `live`: whether it is what a site is shown now. `status` says how the version came about (`draft`, `published`, `superseded`, `restored`). Add `?locale=` for a language other than `en`; each language has its own history.

```bash
curl -X POST "$LOOMWORK_API_URL/v2/content/post/$POST_ID/versions/4/restore/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "restore_as": "draft", "base_version": 7, "change_summary": "Back to the approved wording" }'
# 202 { "status": "accepted", "new_version_number": 8, "version": 8 }
```

`base_version` is the newest version you have seen. If a newer one was saved meanwhile, the answer is `409 STALE_DRAFT` and nothing is written; leave it out to restore on top of whatever is newest. A restore sends the `*.published` or `*.draft` webhook event of the item.

Retention is configurable per tenant, by count or age (see "How many versions there are" above). The version a site is shown is never removed.

Version numbers are at most 1,000,000, `locale` must be a language code, and a request that names no `locale` means `en`, as on the page, post and collection routes (not the environment's default language).

## Scheduling

A schedule publishes an item at a time you choose, and can take it off your site at a later time. An item has one schedule.

### In the Admin UI

Open a page, a post or a collection item. **Schedule…** is beside **Publish** at the top of the editor, and the **Schedule** card is in the side column of the Content tab. Both open the same dialog.

**Making a schedule.** The dialog asks for a date, a time and a time zone, and optionally a time to take the item off the site again (unpublish). Your own time zone is chosen; the list has every zone by city, with its distance from UTC on the day you picked. Before you confirm, a sentence says exactly what will happen and how far off it is, and, when the zone is not your own, what time that is for you. For an item that is already on the site you can instead schedule **only a take-down**: it comes off the site at that time and nothing is published.

**What a schedule publishes.** At its time a schedule does what **Publish** in the editor would do at that moment:

- for an item that is not on the site, it is published with whatever has been saved by then, including changes made after the day you scheduled it;
- for an item that is on the site, every change saved to it by then goes on the site, finished or not. If nothing newer was saved, nothing changes.

So a schedule does not freeze the text you see today. Finish your changes before its time, or cancel it. The same checks apply as for Publish: the content must fit its type in every language, and a publish [hook](/docs/hooks/) can refuse it. The scheduled publish is a version in the [history](#version-history), saved by "Loomwork"; your site's [webhooks](/docs/webhooks/) are told; anyone who has the item open is told. [Who may read the item](/docs/members-only-content/) does not change.

**While a schedule waits.**

- The card says **Scheduled**, with "Publishes on …" and, when set, "Comes off the site on …". Every time has its zone beside it, and your own time under it when that differs.
- A mark beside the item's status at the top of the editor says "Scheduled · Jan 6, 9:00 AM" and takes you to the card. The Pages, Posts and collection lists show the same mark on their rows.
- **Change…** replaces the schedule. **Cancel schedule** asks first, says what will not happen, and changes nothing else.
- An item that a schedule has published and will take down says **On the site, to be taken down**. To change the take-down time, cancel and schedule again.
- If you publish or unpublish the item by hand, the schedule stays, and a notice says so with **Cancel schedule** and **Keep it**: a forgotten schedule would otherwise publish whatever is saved at its time.

**When its time has come.** The card checks by itself, a few seconds after the time and then every twenty seconds for some minutes, then every two minutes, and says what happened: the schedule ran, or it could not run. If a schedule is more than about three minutes past its time and has not run, the card and the list say that the job worker may not be running.

**When a schedule cannot run.** Nothing is published and the schedule ends as **Could not run**, with the time it was meant for, the reason, and what to do next. It will not be tried again automatically. The reasons:

| Reason | What happened |
|--------|---------------|
| Something required was missing or not valid | The content did not fit its type at that moment. The fields are named. |
| A publish hook refused it | What the hook said is shown. (This text comes from your hook and is shown to everyone who can open the item; the read-only demo visitor does not see it.) |
| The item was in review | A [review](#approval-workflow) was open when its time came. A schedule never publishes past the reviewers. |
| The server could not do it | It was tried once a minute for about half an hour (30 times), because of something that may pass: the database, or a hook that did not answer. Then it gave up. |
| It arrived with a backup after its time | A restored schedule that was already overdue does not run by itself. |
| The item was no longer there | |

When a publish stops after some languages have gone on the site (a hook refused a later one), the card says which languages went live, and your site is told of those. A take-down that could not be done says that the item is still on the site. **Dismiss** removes a failure you have seen; one whose item was published afterwards is settled by itself. Each failure is in the [audit log](/docs/audit-log/) once, as `content.schedule.failed`.

**Things worth knowing.**

- The job worker runs the schedules and looks once a minute, so it must be running, and an item goes live within a minute or so of its time. All schedules that are due are run each minute, in turn by environment.
- A time that has already passed is refused as soon as you type it, and so is a take-down time that is not after the publish time.
- Twice a year, where clocks change, a clock time is not a single moment. A time the clocks skip stands for the moment an hour on; a time they show twice stands for the first of the two. The dialog says so when you pick one.
- An item that is in review cannot be scheduled, and a review opened later stops the schedule (see above).
- Moving an item to the trash cancels its schedule, and the dialog says so. Taking it out again does not bring the schedule back.
- While a schedule is running (a moment, or as long as your publish hooks take) it cannot be replaced or cancelled: try again in a minute.
- [Copy and sync](/docs/copy-and-sync/#schedules) and [backups](/docs/backups/) carry schedules, without who made them. What a package says about time is checked as the routes check it.
- Feeds are cached by the API for a few minutes: a post that a schedule takes down can stay in a feed for up to five minutes.
- A schedule made through the API as `recurring` or `embargo` is shown on the card as what it is, with its next time, and can be cancelled but not changed here.

**Content → Scheduled** lists everything that is scheduled in the environment, soonest first, with a link to each item's editor, and says when schedules could not run. Filter by the kind of content, or show what is done, cancelled or could not run (with when each ran or was cancelled). Editors can cancel a schedule from its row.

Viewers can see schedules; Editors, Admins and Owners make, change, cancel and dismiss them. Making and cancelling are in the audit log (`content.schedule.created`, with the times and the zone; `content.schedule.cancelled`), and each run is recorded as the system's (`content.page.published`, by `scheduler`).

### The routes

A write key is needed for all of them: a schedule names content that is not public.

| Route | Purpose |
|-------|---------|
| `POST /v2/content/{type}/{id}/schedule/` | Make the item's schedule, or replace it (`replaced` in the answer says which) |
| `GET /v2/content/{type}/{id}/schedule/` | Its schedule, in whatever state it is; 404 when it never had one |
| `DELETE /v2/content/{type}/{id}/schedule/` | Cancel a schedule that is still to come, or dismiss one that could not run; 409 `NOT_SCHEDULED` when it has run or was cancelled, 409 `SCHEDULE_RUNNING` while a run has it |
| `GET /v2/schedules/` | The environment's schedules; filter with `status` (`upcoming` for all that still have something to do), `content_type`, `from`, `to` |

```bash
curl -X POST "$LOOMWORK_API_URL/v2/content/page/$PAGE_ID/schedule/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "schedule_type": "one_time",
    "publish_at": "2027-01-05T09:00:00+00:00",
    "unpublish_at": "2027-02-01T09:00:00Z",
    "timezone": "Europe/London"
  }'
```

`publish_at` and `unpublish_at` are moments, with `Z` or an offset. With `unpublish_at` alone, for an item that is on the site, the schedule only takes the item down. `timezone` is an IANA zone name under any of its names (`Asia/Kolkata` or `Asia/Calcutta`), or `UTC`; an offset such as `+01:00` is refused. For a one-time schedule it is kept as the zone its maker thought in, and the times themselves are the moments you send. A schedule answers with `status` (`pending`, `active` while it waits to take the item down, `completed`, `cancelled`, `failed`), `created_by`, `created_at` and, when it failed, `failure`: `reason` (`content_invalid`, `hook_refused`, `review_open`, `kept_failing`, `arrived_late` or `content_not_found`), `message`, `at`, `step` (`publish` or `unpublish`) and, when some languages had gone live before it stopped, `published_locales`.

| `schedule_type` | What it does |
|-----------------|--------------|
| `one_time` | Publishes at a time, and optionally takes the item down at another. This is what the Admin UI makes. |
| `embargo` | Runs exactly as `one_time` without a take-down time. It does **not** hide anything before that moment: an item that is already on the site stays there. Keep the item unpublished until then if it must not be seen. |
| `recurring` | Publishes and unpublishes in windows that repeat (`recurring_rule` with days of the week or month, months, start and end dates, excluded dates; `window_start` and `window_end` as `HH:MM`). It is not offered in the Admin UI, which shows such a schedule read-only and can cancel it. Known limits today: window times are compared in the server's time, not in `timezone`; a window must end later in the day than it starts (one that runs past midnight is refused); without `window_end` the item is not taken down; `frequency` is stored and not read; a rule whose first day is more than a year ahead gets no next time and never starts. |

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
