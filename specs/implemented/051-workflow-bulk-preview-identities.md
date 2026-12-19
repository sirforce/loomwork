# 051 - Identities for Workflow, Bulk Operations and Preview Links

Item 0 of the [065 handoff](../065-handoff-workflow-security-content.md). Rewritten on 18 December 2026 from the
original two-paragraph spec (kept at the end), and updated as it was built.

## Problem

Three groups of routes were written early and never switched on:

- workflow definitions and content workflow (`/v2/workflows/…`, `/v2/content/:type/:id/workflow/…`),
- bulk operations (`/v2/bulk/…`),
- preview-link management (`/v2/content/:type/:id/preview/…`, `/v2/preview/:id/`) and the public preview pages
  (`/preview/:token…`).

They read `request.organization` and `request.user`, but nothing authenticated them, so they were never registered.
They recorded who did something as a foreign key to the API's own `User` table, while people sign in to the Admin
UI, whose users live in another database. Nothing mapped one to the other.

Reading the code for this item also found problems that would have shipped with it. All are fixed here; see
"Found while building".

## Decisions

### Who is acting: one `Actor` type

```ts
type Actor =
  | { type: 'admin_user'; id: string; email: string; role: 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER'; super_admin?: true }
  | { type: 'api_key'; id: string; label?: string }
  | { type: 'system'; id: string }
  | { type: 'visitor'; id: string; email?: string };
```

`api/src/shared/actor/` holds the type, `requestActor(request)`, `requireActor(request)`, `actorHasRole()`,
`assertActorRole()` and `storedActor(actor)` (what is written to the database: `type`, `id`, `email` or `label`,
never the role). `shared/actor/route.ts` has `actorWith(request, minimumRole, what)` and `parsed(schema, value)`.
Workflow, bulk and preview use them now; forms, notes and hooks (later items) use the same ones.

- **A person** is named only by the Admin UI. Its CMS proxy already signed the person's email with the secret it
  shares with the API (spec 056). The signature now also covers the person's Admin user id, their **effective role
  in that environment** (per-environment overrides applied; super admins are sent as `OWNER` with a marker) and
  **the environment's id**:

  ```
  X-Loomwork-Actor: <email>
  X-Loomwork-Actor-Id: <admin user id>
  X-Loomwork-Actor-Role: OWNER | ADMIN | EDITOR | VIEWER
  X-Loomwork-Actor-Super: 1                      (super admins only)
  X-Loomwork-Actor-Signature: t=<unix>,v1=<HMAC of "actor:<t>:<email>">,
                              v2=<HMAC of "actor2:<t>:<email>:<id>:<role>:<0|1>:<environment id>">
  ```

  `v1` is kept so the audit log and forms keep naming people from the same header. Id and role are believed only
  with a valid `v2`, no older than five minutes, for the environment of the key the request came with
  (`Organization.externalId`). In production an unsigned name is ignored, as before.
- **Decision (agent): the role travels with the request.** The API cannot look the person up (they are in the
  Admin database), and workflow stages are role-based. The role is asserted by the Admin UI, signed, short-lived,
  and bound to one environment, so a header captured in one environment says nothing in another.
- **Decision (agent): fail closed.** A write-key request that *names* a person the API cannot verify (bad, old or
  foreign signature; a raised role; an Admin UI from before signed roles) is refused with 403 on these routes. It
  is not treated as the bare key, which would hand that person the key's Admin rights.
- A request with a **write key and no person** is an `api_key` actor. It acts with Admin rights inside its
  environment, as write keys do everywhere else in the API. A **read key** never names a person and cannot call
  any route in this spec except the public preview pages. `mcp` is not a person: it acts as its key.
- **Decision (agent): roles are enforced in the API as well as in the proxy.** The signed role makes that
  possible, and it means a direct API caller and the Admin UI get the same answers.

### Data model

Actor foreign keys to the API `User` table are replaced by JSON, like the audit log:

| Table | Was | Now |
|---|---|---|
| `WorkflowHistory` | `actorId` → `User` | `actor Json` |
| `WorkflowInstance` | `assignedToId` → `User` | `assignedTo Json?` (`{ id, email? }`); `assignedToId` stays as a plain indexed column; `assignedToRole` stays; `startedBy Json`, `stageEnteredAt`, `changesRequested` added |
| `WorkflowInstance` | unique on (type, content, organization) for every status | partial unique index: one `IN_PROGRESS` per item |
| `BulkOperation` | `createdById` → `User` | `createdBy Json` |
| `PreviewLink` | `createdById` → `User` | `createdBy Json`; `locale` added |
| `PreviewView` | `viewerUserId` → `User`, `viewerIp` | `viewer Json?`; **`viewerIp` dropped** |
| `PreviewVerificationCode` | `code` in clear | `codeHash`, `attempts` |
| enum `WebhookEvent` | | `WORKFLOW_ALL` added |

Migration `20261228000000_actor_identities` adds the JSON columns, backfills them from the old ids
(`{ "type": "admin_user", "id": <old id>, "email": <User.email> }`), then drops the old columns and their
constraints. Verification codes in flight are deleted (they were stored in clear). **The column drops are not
reversible, but no information is lost:** the old id and email are in the JSON. These tables have never held data
in any installation (the routes were never registered). `tests/db/migration-051.db.test.ts` applies it to a
scratch database at the previous commit with rows in every table.

`WorkflowStage.specificAssignees` are Admin user ids. `assignableRoles`, `autoAssignRole` and `skipRoles` are the
four role names.

### Routes and who may call them

All under `/v2/` with trailing slashes, `{ data }` envelopes, `ApiError` for every failure. Every route here needs
a **write key**, reads included: review state, bulk history and preview links are unpublished information. An id
from another environment or tenant answers **404 with the same body as a missing id**.

| Route | Least role | Success |
|---|---|---|
| `GET /v2/workflows/`, `GET /v2/workflows/:id/`, `GET /v2/workflows/my-assignments/` | Viewer | 200 |
| `POST /v2/workflows/` | Admin | 201 |
| `PATCH /v2/workflows/:id/`, `DELETE /v2/workflows/:id/` | Admin | 200, 204 |
| `GET /v2/content/:type/:id/workflow/` | Viewer | 200 |
| `POST …/workflow/start/` | Editor | 201 |
| `POST …/workflow/action/` | Editor, and the stage's rules | 200 |
| `POST …/workflow/reassign/` | Admin | 200 |
| `POST …/workflow/cancel/` | Editor who started it, or Admin | 200 |
| `POST /v2/bulk/` | Editor; `delete` needs Admin | 202 |
| `GET /v2/bulk/`, `GET /v2/bulk/:id/` | Viewer | 200 |
| `POST /v2/bulk/:id/cancel/` | Editor who started it, or Admin | 200 |
| `POST /v2/content/:type/:id/preview/` | Editor | 201 |
| `GET /v2/content/:type/:id/preview/`, `GET /v2/preview/:id/`, `GET /v2/preview/:id/content/` | Viewer | 200 |
| `DELETE /v2/preview/:id/` | Editor | 204 |
| `GET /preview/:token`, `POST /preview/:token/verify-email/`, `…/verify-code/`, `…/feedback/` | **public** | 200, 202, 200, 201 |

**Workflow rules** (enforced in the API):

- An action is allowed for an `api_key` or `system` actor, an Owner or Admin, the assigned person, a person listed
  in `specificAssignees`, or a role in the stage's `assignableRoles` when the item is not assigned to someone
  else. `skip` also needs a role in `skipRoles`. A Viewer can never act.
- Approving a stage that is final, or has no later stage, ends the review as approved and **publishes through the
  content service** (`modules/content/by-id.ts`: a published version per language, redirects, the content's own
  webhook event). The approval is committed first and the item published after, on its own connection. If the
  publish fails, the review is approved, the answer says `published: false` with a `publish_error`, and the item
  is published from the editor. (Changed after review: publishing inside the transaction could leave an item
  live with its review still in progress, and needed two connections per approval.)
- **Decision (agent): requesting changes returns the item to its author.** Without a `next_stage_id` the item
  stays at its stage, is marked `changes_requested` and is assigned to whoever started the review; the only
  action then is `submit`, by them or an Admin, which puts it back in front of the same stage. With a
  `next_stage_id` it simply moves there.
- **Decision (agent): `stage_id` on an action.** A transition locks the row and refuses (409) when the item moved
  since the request read it. That alone cannot tell "approve what I was looking at" from "approve wherever it is
  now", so an action carries the stage the person saw and is refused when the item is no longer there. It is
  **required when a person acts** (400 without it) and optional for a key acting alone (changed after review).
- **Decision (agent): what is approved is what was read.** An approval is refused (409 `CONTENT_CHANGED`) when
  the item was edited after it reached the stage, unless the reviewer sends `acknowledge_changes`. A resubmit
  after changes restarts the stage's clock.
- One review in progress per item (database index); a finished item can be reviewed again.
- A workflow that has been used cannot be deleted (409: deleting it deletes review history); deactivate it. A
  stage that items are waiting at cannot be removed (409).
- **Reassign target.** The API cannot know who is a member. The Admin UI proxy checks that `assign_to_user_id`
  holds **Editor or higher** in that environment (someone who can act; a Viewer never can) before it forwards the
  request, and sets `assign_to_email` from its own records, discarding anything the browser sent.
  **Decision (agent):** a write key calling the API directly may assign any id; it has Admin rights there already.

**Bulk operations**:

- Offered: `publish`, `unpublish`, `delete` (to the trash), `add_tags`, `remove_tags`, `add_categories`,
  `change_author` (posts only), `workflow_submit`. Each item is found inside the organization and changed through
  the same service and events as the single-item route.
- Also offered (see "API coverage: the follow-up"): `update_fields`, `duplicate`, `move_locale`, `export`,
  `hard_delete`. The first version of this spec refused them by name, because as written they changed rows around
  validation, versions and events. They are now built through the real services.
- The worker (`bulk`, never started before) is in the worker registry. Running is idempotent: each item's result
  is saved as it finishes, a retried job carries on with the items still pending, and one job exists per
  operation. A cancel wins over a running worker and stops it before the next item. An operation that cannot be
  queued is marked failed with a message, not left pending.

**Preview links**:

- `public` (optionally with a password), `email_allowlist`, `login_required`.
- The four public routes are the only unauthenticated routes added. They are rate limited per address (120 a
  minute to view; 20 per ten minutes for anything that sends mail or checks a guess), answer 404 for anything
  that is not a live link and 410 for an expired one, and read content only inside the link's own organization.
- `email_allowlist`: `verify-email` always answers 202 with the same body (the list cannot be probed) and sends
  at most three codes per address and link in ten minutes. A code is six digits from the system's secure
  generator, stored as an HMAC bound to the link and address, good for ten minutes, five attempts (counted
  atomically, so parallel guesses cannot share one) and one use. `verify-code` returns a **viewer pass**
  (`v1.<link>.<email>.<expiry>.<mac>`, at most 24 hours and never past the link's expiry). Only that pass, sent
  as `X-Preview-Pass`, opens the link, and only while the address is still on the list. Creating such a link is
  refused when the API has no email configured.
- Guess limits that do not depend on the address limiter: ten wrong passwords in a row lock a link for fifteen
  minutes; an address is stopped for a day after fifteen wrong codes for a link. A request that carries a password
  is rate limited as a guess. Mail is sent without awaiting it, so the answer takes the same time for a listed
  and an unlisted address; the code is in the body, not the subject. View rows are capped at 2,000 per link.
- A link's token is never written to the request log (`/preview/[redacted]`) or the audit log (the route pattern
  is recorded for everything under `/preview/`).
- Link passwords are hashed with the API's existing password helper (bcrypt) and sent as `X-Preview-Password`.
  Tokens are 32 random bytes. **Decision (agent):** tokens are stored as issued so the Admin UI can show a link
  again; they are in no backup and no audit entry.
- `login_required` links are opened by a signed-in member through `GET /v2/preview/:id/content/` (the Admin UI's
  proxy), which records the view under that person. On the public route they answer 401 `needs: login`.
- **Decision (agent): viewer IP addresses are not stored.** They were collected "for analytics" and read by
  nothing.

### Route inventory

`api/tests/db/route-inventory.db.test.ts` reads every route the app registered (`fastify.routeInventory`, kept by
reference so hooks added later are seen) and fails when one has no marked authentication hook and is not in
`api/src/shared/http/public-routes.ts`, where each open route has the reason it is open. `apiAuth`, `adminAuth`,
`jwtAuth` and the provisioning check are marked with `markAuth()`. The internal routes' plugin-wide hook became
`guardRoutes()` (the same check, on each route's own options) so the inventory can see it. It lives under
`tests/db` because building the app needs the database client.

### Authorization fixture and matrix

`api/tests/db/access-fixture.ts` (exported from `fixtures.ts`) and `admin/tests/fixtures/access.ts` build the
matrix of the handoff's section 3.2 with the same ids on both sides: tenants A and B; environments A-Dev, A-Prod,
B-Dev; a read and a write key each, plus a revoked, an expired and a rotated-in secondary key; and the people
(super admin, A Owner, A Admin, A Editor who is Viewer in A-Prod, A Viewer, B Owner, a user with no memberships,
the demo visitor).

- `api/tests/db/access-051.db.test.ts`: all 20 authenticated routes × no credentials, bad credentials, revoked
  and expired keys, a write key in the query string, a read key, other environments' and tenants' keys and people
  (404 equal to a missing id; nothing changed), people below the role, the Editor who is a Viewer in A-Prod,
  forged and replayed identities in production mode, and the three allowed cases (least role, super admin,
  rotated key); every mutation's audit entry; and demo-visitor masking. A last test fails when a route of these
  groups is not in the table.
- `admin/tests/unit/api/cms-proxy-051.test.ts`: 20 routes × 8 people × 3 environments through the real proxy
  route and the real permission code: refused with 403 and the API never called, or forwarded with the write key
  and an identity that **the API's own verifier** accepts for that environment and no other.
- `admin/tests/unit/lib/holds-role.test.ts`: `holdsRole()` for every person, environment and role.

### Admin UI

- `cms-proxy-rules.ts`: `workflows` writes and `…/workflow/reassign` need Admin; the rest follow the existing
  rule (Viewers read, Editors write). Unknown areas under `admin/` stay Admin-only (tested).
- `proxy-path.ts`: these areas are read with the write key.
- `actor-headers.ts`: `identityHeaders()` signs id, role, super-admin marker and environment.
- `permissions.ts`: `holdsRole(userId, tenantId, environmentId, role)`; `checkPermission` says when it allowed a
  super admin.
- `workflow-proxy.ts`: the reassign check.
- The read-only demo visitor can change nothing (existing rule), sees no preview links, and gets these responses
  with addresses and reviewer comments masked by the API.
- Settings → Webhooks offers the workflow events.
- **No new screens.** The workflow, bulk and preview screens are separate work ("Still pending" in `CLAUDE.md`).

### Events, audit, backups

- Webhook events `workflow.started`, `workflow.stage_changed`, `workflow.approved`, `workflow.rejected`,
  `workflow.cancelled`, `workflow.all`. The enum values existed; the API never exposed or fired them. They fire
  after the write, from the real actions, and a failure to queue one never fails the action.
- Every mutating route is in the audit route map; what reviewers do on the public routes is recorded in the
  link's environment, never with the token.
- **Backups (spec 064).** Workflow **definitions** are configuration: they travel in the `settings` section of a
  complete package and are restored by name on a Replace restore, never deleted. On another installation the
  people named at stages are left out, with a note. Items in review, their history, bulk operations and preview
  links are **work in flight and never in a package** (`not_included`). A Replace restore deletes and recreates
  content under new ids, so it cancels reviews in progress on that content (history kept, with a note), removes
  its preview links, stops queued bulk operations, and says so in `to_finish`.

### Not in this spec

- Screens. Token-level access control (spec 035).
- Restoring an item from the trash. The trash can be listed and emptied through the API; putting an item back
  (and deciding what happens when its slug has been taken since) is its own piece of work.

## API coverage: the follow-up

**Rule (18 December):** everything an item delivers must be doable through the API with a key; nothing may exist
only in Admin UI code. Checking this spec against that rule found four gaps. All four are closed here.

| Capability | Route |
|---|---|
| Find an item's id from its slug, page type, collection or number; list what is in the trash | `GET /v2/admin/content-items/?type=…` |
| Set up, read, change and delete review workflows | `POST`, `GET`, `PATCH`, `DELETE /v2/workflows/…` |
| Send an item for review, act on it, hand it over, cancel, read its state and history | `/v2/content/{type}/{id}/workflow/…` |
| What is waiting | `GET /v2/workflows/my-assignments/` |
| Tell people an item is waiting | `POST /v2/content/{type}/{id}/workflow/notify/` |
| Preview links: make, list, read (with views and feedback), delete, read as a member | `/v2/content/{type}/{id}/preview/`, `/v2/preview/{id}/…` |
| Open a preview as a reviewer: view, ask for a code, verify it, leave feedback | `/preview/{token}…` (no key) |
| Bulk: every operation, list, read, cancel, download an export | `/v2/bulk/…` |
| The shape of every request and reply above | `GET /openapi.json` |

`e2e/fresh-install/051-api-only.mjs` does all of it on a clean install with a write key and nothing else.

### 1. An item's id

The id-based routes (version history, scheduling, workflow, preview links, bulk operations) take an item's id,
and no route gave one: the delivery routes name items by slug, and the Admin UI was expected to know. There was
also no way to see the trash.

`GET /v2/admin/content-items/` lists the items of one `type` (`page`, `post`, `collection_item`) with `id`,
`slug` (or `collection` and `item`), `page_type`, `status`, `trashed`, `deleted_at` and `updated`, newest change
first, 25 a page (100 at most). Filters: `slug`, `page_type`, `collection`, `item`, `status`, `trashed=true`.
Write key (drafts and the trash are not public), any role, one environment. Through the Admin UI: Viewer.

- **Decision (agent):** a list with filters, not a single lookup, so the same route finds one id and feeds a bulk
  operation. No titles or field values: it is an index, and the item's own route has the content.
- **Decision (agent):** a trashed item whose slug was taken again is stored under an internal name; the list shows
  the slug it had.

### 2. The five bulk operations

Each goes through the content services, so validation, versions, events, slug rules and audit are the same as for
one item.

| Operation | Role | What it does |
|---|---|---|
| `update_fields` | Editor | Merges `parameters.fields` into each item and saves a **draft**; what is published stays live. `parameters.publish: true` publishes instead. `parameters.locale` picks the language. Posts take `title`, `body`, `summary`, `featured_image`, `featured_image_alt`, `seo_title`, `meta_description`, with the limits of the post routes, checked before anything is queued. As with the single-item routes, a page's or collection item's fields are not checked against its type. |
| `duplicate` | Editor | A new draft with every language's latest content and search settings (a page kept out of search stays out), under `<slug>-copy` (then `-copy-2` … up to 50). Posts keep author, tags and categories; a collection item gets the next number. The result's `item` names the copy. |
| `move_locale` | Editor | Copies the latest content in `from_locale` into `to_locale` as a draft. **Decision (agent):** the source is kept. Removing it would delete its version history, and whether to unpublish or delete it afterwards is a person's decision, made with the existing operations. |
| `export` | **Admin** | Checks each item, then `GET /v2/bulk/{id}/download/` returns a package of the ones found, as they are at that moment (the format of the export routes; media referenced, not embedded). Nothing is stored. The read-only demo visitor never gets it. |
| `hard_delete` | **Admin** | Removes for good, with versions, schedules, reviews and preview links. Needs `parameters.confirm: true` (400 otherwise, saying it cannot be undone) and works **only on items already in the trash** (per-item failure otherwise). The trash check and the delete are one statement, so an item restored in between is not removed. |

- Limits per operation: 100 items, 50 for `duplicate`, 25 for `hard_delete`.
- A parameter the operation does not take is refused (400), so a `confirm` or `publish` sent to the wrong
  operation is a visible mistake.
- **Decision (agent): two steps to destroy.** `hard_delete` never removes something live: `delete` first (to the
  trash), then `hard_delete`. One request cannot take published content off the site and out of the database.
- **Decision (agent): no restore from the trash here** (see "Not in this spec").
- Idempotency: results are saved per item, and a retried job only does what is still pending. A worker that dies
  between copying an item and saving that result would copy it again on retry; the copy is a draft and is named in
  the result.

### 3. Review mail

- Sent automatically in the two cases where the API has an address: to the **author when changes are requested**,
  and to the **person an Admin reassigns the item to**. Not to the person who just acted.
- A stage names its people by Admin UI id or by role, and the API has no addresses for either (people live in the
  Admin UI). So reaching a stage mails nobody by itself. `POST /v2/content/{type}/{id}/workflow/notify/` with
  `{ emails, message? }` (Editor; up to 20 addresses) sends the same mail to the people the caller names, one
  mail each so nobody sees who else was asked.
- Through the Admin UI, every address must belong to a **member of the tenant** who holds Editor or higher in that
  environment; any other address gives one 404 for the whole request, whether it belongs to nobody, to someone
  elsewhere or to a platform super admin.
- One environment sends at most **100 review mails an hour**, the notify route and hand-overs together, whoever
  calls and from wherever (429 on the route; a hand-over's mail is skipped). The route is also limited to 30
  calls per 10 minutes per caller address.
- The mail is plain text in a fixed shape: the item's title, workflow, stage, who sent it, and the optional
  message (line breaks only). No links, because the API does not know where the Admin UI is; no content.
- A mail that cannot be sent never fails the action that caused it. With no email configured
  (`RESEND_API_KEY`, `FORMS_FROM`), the notify route says so with 400.
- **Decision (agent):** a write key on its own may name any address, as it may in a form's notify step: a write
  key is the environment's Admin. The hourly cap bounds what one environment can send from the installation's
  address. An installation that gives write keys to people it does not trust should leave email unconfigured
  on the API or review this decision.
- The stage settings `notify_assignees` and `notify_on_entry` are stored and returned, and do not send mail by
  themselves. A client reads them to decide when to call the notify route.

### 4. Typed shapes in the API reference

These routes check their input in the handler, after the caller is known, so the framework was told only "an
object" and the reference showed no fields. `api/src/shared/http/route-docs.ts` holds documentation shapes per
route (`*.docs.ts` next to each routes file): request bodies and queries generated from the same zod schemas the
handlers use, replies written out. A transform puts them into the OpenAPI output.

- **Decision (agent):** documentation only. Validation, and the order of errors (who are you, may you, is the
  input right), are unchanged. Declaring the bodies to the framework would have answered a bad body before an
  unknown caller.
- The authorization matrix checks every successful reply against its documented shape, so the reference cannot
  drift from the code without a test failing. Writing that check found five shapes I had first documented wrong.

### Independent review of the follow-up

A separate agent that did not write the code read the whole change. It found no way across tenants or roles, and:

| Severity | Finding | Fixed |
|---|---|---|
| High | `duplicate` copied each language's **oldest** version, not its latest (a reversed list fed to a map). The tests passed because every version had the same text | Yes; a test now edits a page three times in two languages before copying it |
| Medium | `update_fields` on posts checked field names but not values: an empty or over-long title, a `javascript:` image address | Yes: the post routes' limits, checked before queueing |
| Medium | The notify route's limit was per caller address, so everyone behind the Admin UI shared one bucket and a direct caller had no environment-wide cap; recipients saw each other | Yes: 100 an hour per environment, one mail each |
| Medium | Mail "when an item reaches a stage that names you" could never send: a stage stores ids, not addresses. The spec and route text claimed it | Yes: the dead condition is gone and the text says what is true |
| Medium | `hard_delete` checked the trash, then deleted without checking again; a restore in between would have removed a live item | Yes: one statement inside the transaction |
| Low | Through the Admin UI, a platform super admin's address was accepted as a recipient (and so revealed) | Yes: members of the tenant only |
| Low | The spec said page and collection fields are checked against their type. They are not, here or in the single-item routes | Text corrected |
| Low | A copy lost its search settings (a page kept out of search became indexable) | Yes |
| Low | A copied collection item is found by "the first number above the previous highest"; another item created in the same collection at the same instant could be named in the result instead | Noted in the code; the copy exists either way |
| Low | Review mail is sent before the action answers, so a slow mail provider slows a hand-over (up to its 15-second timeout) | Left: it happens only on hand-over and changes requested, and failures are swallowed |

Not changed, and worth knowing: collection keys and page type slugs cannot contain `/` (they are checked when
created), so an export selector cannot be mis-split.

### Tests added

| Where | What |
|---|---|
| `api/tests/db/bulk.db.test.ts` | The five operations on pages, posts and collection items; roles; confirmation; another tenant; the demo visitor; the download |
| `api/tests/db/content-items.db.test.ts` | Ids, filters, paging, the trash, roles, isolation, bad input |
| `api/tests/db/workflow.db.test.ts` | Review mail: who is told and when, the notify route, no email configured, a failing provider |
| `api/tests/db/access-051.db.test.ts` | Two more routes in the matrix (22); every allowed reply checked against the reference |
| `api/tests/unit/http/route-docs.test.ts` | The shapes reach `/openapi.json`; a bad body from an unknown caller is still 401 |
| `admin/tests/unit/api/cms-proxy-051.test.ts` | The two routes in the proxy matrix; review mail only to members who can act |
| `e2e/fresh-install/051-api-only.mjs` | All of it on a clean install with a write key alone |

## Found while building (fixed here)

In code that was not reachable before this change:

1. **Content by id alone.** Starting a workflow, creating a preview link and reading a preview looked content up
   without the organization; a workflow approval and every bulk operation changed rows by id alone, without
   versions or events.
2. **Email-gated previews did not gate.** After any one person verified an address, a viewer was believed on
   saying they were that address. Codes came from `Math.random()`, were written to the log and stored in clear,
   with no limit on attempts.
3. **Preview link passwords** were stored and compared in clear, and link tokens were 6 random bytes.
4. **Bare errors** throughout the three modules became 500s.
5. **Workflow actions were not atomic**: two reviewers could both approve.
6. **An item could be reviewed only once**, ever (the unique index covered finished reviews).
7. **The bulk worker was never started**, and its queue function only wrote to the console.

In code that was live:

8. **Audit action names.** Since the move to Fastify 5, a create sent to the documented address with its trailing
   slash (`POST /v2/pages/`, `/v2/posts/`, `/v2/media/`, `/v2/admin/forms/` and others) was recorded under the
   generic action `api.post`. The entry was written, with who, path and status; only the action name was wrong,
   so a filter on `content.page` missed it. The lookup now ignores the trailing slash. **Decision (agent):** this
   is a correctness bug in the audit log, not a security issue (nothing was hidden or reachable), so it was fixed
   here and not treated as a stop condition. Entries already written keep the generic name.

9. **`pnpm lint` did not run** in either package: the API had no ESLint 9 configuration and the Admin UI called
   `next lint`, which Next.js 16 removed. Repaired at Brent's request (18 December): flat configurations
   (`api/eslint.config.mjs` with `typescript-eslint` 8, `admin/eslint.config.mjs` with `eslint-config-next`), the
   automatic fixes applied (type-only), and the handful of real findings fixed by hand. What remains is a backlog
   in existing code (API 142, Admin 130: mostly `require-await`, unsafe `any` use, and the React Compiler rules
   about state set in effects and refs read during render). Those are warnings, and each script allows exactly
   today's number (`--max-warnings`), so a new warning fails and the count can only go down.

## Independent review

A separate agent that did not write the code reviewed the diff against this spec. No critical findings, and no
way found across tenants, environments or roles. Fixed before the commit:

| Finding | Fix |
|---|---|
| Link tokens reached the audit log on a refused `GET /preview/:token`, and the request log on every view | Route pattern recorded for everything under `/preview/`; request log redacts the token; tests for both |
| Link passwords could be guessed at the view rate, with no counter of their own | Per-link lock after ten wrong in a row; password requests limited as guesses |
| Email codes had no cap beyond ten minutes | An address is stopped for a day after fifteen wrong codes for a link |
| `verify-email` took longer for a listed address | Mail is not awaited |
| A restore stored workflow stages unchecked, and the service trusted them | Restored workflows go through the same validation as the API; stored stages are read defensively |
| The demo visitor got unmasked addresses from a list asked for without its trailing slash | Masker lookup ignores the trailing slash |
| An approval could publish without being recorded, and held two connections | Approval committed first, publish after, with `publish_error` |
| An approval published whatever the draft was at that moment | `CONTENT_CHANGED` unless acknowledged |
| People with `'`, `&` or `?` in their address would have been refused | The identity check accepts any address-shaped value; the signature vouches for it |
| `stage_id` optional for people | Required for people |
| A bulk operation whose job gave up stayed in progress; an unreachable queue hung the request; a run left one audit entry | Marked failed when attempts run out; five-second limit on queueing; `bulk.completed` / `bulk.failed` recorded with counts |
| Smaller: the mail-failure log could quote the address; a log test could not fail; view rows unbounded; a cancelled review kept its assignee; the code was in the mail subject; passwords over 72 bytes; v1 and v2 signatures shared a prefix | All fixed |

Left as they are, knowingly:

- **A workflow made the default for one kind of content replaces a default that covered it and others.** Documented.
- **Trashing an item leaves its review in progress** until someone cancels it; it shows as "Deleted item".
- **A bulk item that finished in the instant before a cancel** is done but not counted in `processed_items`.
- **An environment whose API organization has no `externalId`** (not created by the Admin UI) refuses every
  person, by design; such an environment is used with its keys.
- **A write-key holder can leave the person out and act as the key.** Fail-closed protects against a wrong or
  outdated Admin UI, not against someone who holds the key: they have Admin rights in that environment already.
- The partial unique index is not expressible in `schema.prisma`; a comment there says so, and the test with four
  simultaneous starts fails if it is ever dropped.

## Acceptance

- [x] Workflow, bulk and preview-link routes work through the Admin UI proxy and with write keys
- [x] Actors are recorded with Admin UI identities (`Actor`), and the API `User` foreign keys are gone
- [x] No route in these groups, or anywhere else, is reachable without authentication unless it is on the public
      list with a reason (route inventory test)
- [x] The authorization matrix passes for every route in the table, in the API and in the Admin UI proxy
- [x] Headers naming a person are ignored for read keys, and refused when they do not verify
- [x] The migration applies on a fresh database and on one at the previous commit with rows present
- [x] Two simultaneous approvals give one outcome
- [x] `holdsRole()` is right for every row of the fixture
- [x] Fresh install: the routes work for the Demo tenant through the Admin UI proxy

## Gates that do not apply

- Playwright for new screens: **n/a**, no screen is added. The fresh-install proof drives the Admin UI's proxy
  in a production build instead, and the existing browser tests are run for regressions.
- Clients, starters, the CLI and the .NET library: **n/a**, nothing in delivery changes.
- Outbound guard: **n/a**, the only outbound call added is the existing email sender to its fixed host.

---

*Original spec (roadmap, 038):* authenticate the three route groups with `adminAuth()`; forward the signed-in
person from the Admin UI proxy; replace actor foreign keys with an `actor` JSON; assign workflow stages to Admin
users and roles; test route auth, actors and each flow against the database.
