# 051 - Identities for Workflow, Bulk Operations and Preview Links

Part of the [open source launch roadmap](038-open-source-launch-roadmap.md). Pending.

## Problem

The workflow (`/v2/workflows/…`, `/v2/content/:type/:id/workflow/…`), bulk operation (`/v2/bulk/…`) and
preview-link management (`/v2/content/:type/:id/preview/…`) routes read `request.organization` and
`request.user` (or `request.writeToken`), but no authentication runs on those route groups, so every call
fails with a server error. They also record actors (`createdById`, workflow assignees, reviewers) as foreign
keys to the **API's own** `User` table, while people sign in to the **Admin UI**, whose users live in the
admin database. There is no mapping between the two.

## Proposal

1. Authenticate these route groups with `adminAuth()` (API key or admin JWT), so `request.user.organizationId`
   is set. Write operations need a write key.
2. The Admin UI's CMS proxy forwards the signed-in person as `X-Loomwork-Actor: <admin user id>` and
   `X-Loomwork-Actor-Email` headers (only honoured when authenticated with the environment's write key).
3. Replace actor foreign keys with an `actor` JSON (`{ type: 'admin_user' | 'api_key' | 'system', id, email }`),
   like the audit log; migrate existing `createdById` columns to nullable and backfill.
4. Workflow assignment to Admin UI users and roles: assignee ids are Admin user ids or role names; the
   Admin UI resolves names and sends notifications.
5. Tests: route auth (401/403), actor recorded from proxy headers, headers ignored for read keys, DB tests for
   each flow end to end.

## Acceptance

- [ ] Workflow, bulk and preview-link routes work through the Admin UI proxy and with write keys
- [ ] Actors are recorded with Admin UI identities
- [ ] No route in these groups is reachable without authentication
