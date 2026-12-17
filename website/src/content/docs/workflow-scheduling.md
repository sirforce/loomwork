---
title: Workflow, scheduling and versions
nav: Workflow and scheduling
description: Version history with compare and restore, scheduled publishing with time zones, recurring windows and embargoes, approval workflows and bulk operations.
updated: 2026-12-16
---

These features are API-first today. Admin UI screens for them are planned.

Routes take a content type (`page`, `post` or `collection_item`) and the item's id.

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

## Approval workflow

> **In development.** The workflow engine and its routes exist, but authentication on the workflow routes and the Admin UI screens are still being finished.

Workflows are multi-stage approval pipelines, for example Draft → Editorial → Legal → Final. Each stage is assigned to users or roles who can approve, reject, request changes or reassign. Content moves through the stages in order and is published at the end. People get an email when content reaches their stage and when changes are requested. Routes live under `/v2/workflows/` (definitions and `my-assignments`) and `/v2/content/{type}/{id}/workflow/`.

## Bulk operations

> **In development**, like workflow: the service exists; route authentication and Admin UI multi-select are being finished.

Bulk operations run in the background with progress tracking: publish, unpublish, delete, update fields, add or remove tags and categories, change author, duplicate, export and submit to workflow. Routes live under `/v2/bulk/`.
