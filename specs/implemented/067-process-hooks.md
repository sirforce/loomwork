# 067: Process hooks: code modules and HTTP gates

Status: implemented. Item 2 of [065](../065-handoff-workflow-security-content.md).
Hook contract version: **1**.

## Problem

Webhooks report what already happened. Nothing lets an installation **change** what is about to be written or
**refuse** it: "a page cannot be published without a legal line", "normalise phone numbers before a response is
stored", "ask our approval service before a review is decided". This spec adds hooks that run around an action.

## The contract (public API, version 1)

Everything in this section is public API. A change to it after this spec is a breaking change and needs a new
contract version.

### Events

Names are `<area>:<resource>:<stage>_<action>`. The list is closed: an unknown name is refused when a module
loads or a gate is saved.

| Area and resource | Actions | Stages |
|---|---|---|
| `content:page`, `content:post`, `content:collection_item` | `create`, `update`, `publish`, `unpublish`, `delete` | `before`, `after` |
| `forms:submission` | `create` | `before`, `after` |
| `forms:review` | `decide` | `before`, `after` |
| `forms:step` | `run` | `before` |
| `notes:note` | `create`, `resolve` | `after` |

37 events: 30 for content, 4 for forms, `forms:step:before_run`, which is what a pipeline's `hook` step
calls, and the two `notes:note` events of [spec 071](071-review-notes-on-drafts.md), which joined before
version 1 shipped (announce only; no gate receives them). They are typed constants in `api/src/shared/hooks/events.ts` (`HOOK_EVENTS`) and in the MIT client
package (`@loomwork-cms/client`, `HOOK_EVENTS`), and a test keeps the two lists equal.

One write can fire more than one event, and the publish events follow what happens to what is live, not the
status word in the request:

- `publish` fires whenever a write puts content live: publishing a draft, creating an item as published, and
  **any change to an item that is already live** (that change goes live too).
- `unpublish` fires when a live item stops being live (status `draft` and nothing else).
- A draft saved on top of a live item fires neither.

- **Decision (agent), after the independent review:** the first version fired `publish` only when the status
  went from draft to published. An edit of a live page, or a draft saved over it and then published, reached
  the public without the publish gate. The events now follow what the services do.

### Kinds

| Kind | Stage | What it can do | When it fails |
|---|---|---|---|
| `announce` | `after` | Nothing to the action. It is told | Logged. The action already happened |
| `transform` | `before` | Returns a changed payload | The payload stays as it was; logged and audited |
| `gate` | `before` | Allows, or refuses with a message. Nothing is written | By its failure mode: **closed** (refused) by default, or open |

- `transform` is accepted only where there is something to change: `content:*:before_create`,
  `content:*:before_update`, `forms:submission:before_create`, `forms:review:before_decide`. Declaring a
  transform on any other event is refused at load.
- Order for one event: every transform by `priority` ascending, ties by name; then every gate (code and HTTP
  together) by `priority` ascending, ties by name. Gates see the transformed payload. The first refusal ends
  the run.
- **Decision (agent): transforms before gates, whatever their priorities.** A gate that checked a payload which
  a later transform then changed would have approved something it never saw.

### Payloads

A payload is plain JSON. `target` names what is acted on and is never changeable.

| Event | Payload |
|---|---|
| `content:*:*_create`, `*_update` | `{ target, input }`: `input` is the request body the API accepted (`fields`, `status`, `locale`, `seo`, and for posts `title`, `body`, `summary`, …) |
| `content:*:before_publish`, `before_unpublish`, `before_delete` | `{ target, current, input? }`, all read-only. `current` is the item as it is stored now, in the language being written (`{ locale, fields }`, or `{ locale, title, body, summary }` for a post; `null` for an item that does not exist yet). `input` is what the write that causes this sends, when there is one. What goes live is `current` with `input` on top |
| `content:*:after_publish`, `after_unpublish`, `after_delete` | `{ target }` |
| `forms:submission:*_create` | `{ target: { form, form_id }, input: { answers, hidden } }` (after: plus `submission_id`, `status`) |
| `forms:review:*_decide` | `{ target: { form, form_id, submission_id, step }, input: { decision, comment } }` |
| `forms:step:before_run` | `{ target: { form, form_id, submission_id, step }, input: <the step's designed body, or { answers, hidden, outputs }> }` |

`target` for content: `{ type, slug }` for pages and posts (with `page_type` for pages), `{ type, collection,
item }` for collection items; `id` too once the item exists. A scheduled publish names the item by `{ type, id }`.

- **Decision (agent): a publish gate is shown the content.** The first draft of this contract told a publish gate
  only which item. Writing the example "no publishing without a legal line" showed that such a gate could not
  decide anything, so `current` and `input` were added before the contract was fixed.

**What a transform may change.** It returns a new `input`. The result is checked exactly as the original was:

1. It is parsed with the **same schema** the route used, so a field the API would reject is rejected here.
2. Identity and state may not change: `slug`, `page_type`, `key`, `locale`, `status`, `author`, and for a review
   `decision`. A transform cannot publish, move or re-home anything.
3. There is no organization or environment in a payload to change. The action's organization comes from the
   request and is never read back from a hook.

A result that fails any check is discarded whole: the payload stays as it was, the failure is logged and audited
(`hooks.transform.failed`), and the action goes on. **Decision (agent):** a broken transform does not block
work; a gate is the tool for blocking.

For a form response, changed `answers` are validated again against the form, as a visitor's would be.

### Context

Every hook also receives a read-only context:

```json
{ "contract": 1, "event": "content:page:before_publish", "id": "<unique per call>",
  "environment": { "id": "<Admin UI environment id>", "slug": "…", "name": "…", "tenant_id": "<Admin UI tenant id>" },
  "actor": { "type": "admin_user", "id": "…", "role": "EDITOR" } }
```

`actor.type` is `admin_user`, `api_key`, `system` or `visitor`. **Decision (agent):** no email address. A hook
that needs to know who a person is has the id; addresses are personal data and gates are other people's servers.

A hook receives nothing else: no key, no secret, no database client, no way to name another environment.

### Results

- Gate: `{ "allow": boolean, "message"?: string }`. HTTP gates may add `"patch": object`.
- Transform: the new `input` object.
- Announce: nothing.

Validated strictly: an unknown key, a wrong type, a `message` over 500 characters or a body over 64 KB is a
failure of the hook, handled by its failure mode. `message` is shown to people as plain text.

`patch` is merged into `input` (top level; `fields` and `answers` one level deeper) and then checked exactly like
a transform's result. A patch that fails the checks is dropped and the gate's `allow` still stands.

### Refusal

A refused action writes nothing and answers `422` with code `HOOK_REFUSED`, the gate's message (or "This was
refused by a hook (<name>)."), and `details: { hook, event }`. In the background the same refusal becomes the
item's failure: a bulk item fails with the message, a scheduled publish fails and says why, a review whose final
approval cannot publish reports `publish_error`.

## Code modules

- Files in `HOOKS_DIR`, loaded at startup **only if named** in `HOOKS_ENABLED` (comma-separated file names). A
  file that is in the folder and not in the list is never read.
- `.js` and `.mjs` always. `.ts` when the Node that runs the API can load TypeScript itself (Node 22.18 or
  later); otherwise startup fails and says so.
- A module exports `hooks`, an array:

```js
export const hooks = [
  {
    name: 'legal-line',                       // unique in the installation
    event: 'content:page:before_publish',     // or events: [...]
    kind: 'gate',
    priority: 10,                             // default 100
    timeout_ms: 2000,                         // default 2000, at most 10000
    environments: ['<environment id>'],       // optional; default: every environment
    handle(payload, context) {
      return { allow: false, message: 'Add the legal line before publishing.' };
    },
  },
];
```

- **A module that is listed and cannot be loaded stops the API from starting**, with the file and the reason:
  an unknown event, a kind the event does not take, a duplicate name, a missing `handle`. **Decision (agent):**
  a gate that silently did not load would be a control that silently stopped working.
- **Decision (agent): each module runs in its own worker thread**, started with an empty environment and a
  memory limit.
  - It has no `DATABASE_URL`, no key and no secret to read, and it cannot reach the API's database client.
  - It gets copies of the payload and context, so it cannot change the API's objects.
  - A call that passes its timeout ends the thread, which is started again for the next call. That is the only
    way to stop code that never yields, and it is why a slow or looping hook cannot hold up unrelated requests.
  - This is containment of mistakes, not a sandbox against a hostile module: a module is code the operator chose
    to install, and it can still use the network and read files the process can read. The docs say so.
- Both the API and the job worker load the modules (bulk operations, scheduled publishing and form pipelines
  run in the worker).

Settings: `HOOKS_DIR` (unset: no code hooks), `HOOKS_ENABLED`, `HOOKS_TIMEOUT_MS` (default for hooks that set
none; 2000, at most 10000).

## HTTP gates

Configured per environment by **Admins** under **Settings → Hooks**, or through the API.

| Field | |
|---|---|
| `name` | Unique in the environment |
| `events` | One or more `before_` events |
| `url` | `https` in production. The outbound guard applies (no private addresses unless `OUTBOUND_ALLOWED_HOSTS`), and `WEBHOOK_ALLOWED_HOSTS` when set |
| `timeout_ms` | Default 2000, at most 10000 |
| `fail_mode` | `closed` (default): a timeout, an error or an answer that is not valid refuses the action. `open`: it lets it through |
| `priority` | Default 100 |
| `include_answers` | Forms events: send respondents' answers. Off by default (personal data); without it a gate gets field names only |
| `is_active` | |

- The request is `POST` JSON `{ contract, id, event, environment, actor, payload }` with
  `X-Loomwork-Event`, `X-Loomwork-Hook` (the gate's id), `X-Loomwork-Delivery`, `X-Loomwork-Timestamp` (seconds)
  and `X-Loomwork-Signature: sha256=<HMAC-SHA256 of "<timestamp>.<body>" with the gate's secret>`: the webhook
  signature, so one verifier serves both. `verifyHookSignature` in `@loomwork-cms/client` checks it and refuses
  a timestamp more than five minutes from now (a replay).
- The secret is generated by the server, shown **once** when the gate is created or its secret is rotated, and
  never returned again.
- Redirects are not followed. Only a `2xx` with a valid JSON result counts as an answer.
- **Every gate decision is audited**: `hooks.gate.allowed`, `hooks.gate.refused`, `hooks.gate.failed` (with the
  failure mode and what it led to), with the hook's name, the event, the duration and the actor. Never the
  payload, the message's content beyond 200 characters, the address's query string or the secret. Code gates
  are audited the same way.
- **Decision (agent): no retry.** A gate is in the path of a person's click. One attempt inside the timeout,
  then the failure mode decides.
- **Decision (agent): no cache of gates.** Each `before_` action reads the environment's active gates (one
  indexed query), so a gate that was just added or switched off takes effect on every replica at once.

### API

All under `/v2/admin/hooks/`, write key, **Admin** role.

| Route | |
|---|---|
| `GET /v2/admin/hooks/` | `contract`, the events with the kinds each takes, the code hooks that apply to this environment (read-only), and the gates |
| `POST /v2/admin/hooks/gates/` | Create. The reply has `secret`, once |
| `GET`, `PATCH`, `DELETE /v2/admin/hooks/gates/{id}/` | Read, change, delete |
| `POST /v2/admin/hooks/gates/{id}/rotate-secret/` | A new secret, shown once |
| `POST /v2/admin/hooks/gates/{id}/test/` | Sends a signed sample for one of the gate's events and reports what came back: status, duration, the parsed result or why it was not valid. Changes nothing |

## Forms

- `forms:submission:before_create` runs after validation and spam checks, before anything is stored. A refusal
  answers the visitor `422` with the gate's message. `after_create` runs once the response is stored.
- `forms:review:before_decide` runs before a reviewer's decision is applied; `after_decide` after.
- **A new pipeline step, `hook`**: calls one HTTP gate (by id) or one code hook (by name) with the response.
  - Config: `{ gate: "<id>" }` or `{ module: "<name>" }`; optional `body` (a designed JSON body with variables,
    as in a webhook step; default `{ answers, hidden, outputs }`); optional `capture` (names and paths, read
    from the result's `patch`).
  - It always captures `allow` (true or false) and `message`, so a following `branch` step can route on
    `$steps.<id>.output.allow`.
  - A refusal does not fail the step: it is an answer. A hook that fails (timeout, error, invalid answer)
    follows the gate's failure mode, or for a code hook counts as refused; the timeline says which.
  - `patch` changes nothing in the response. It is read for captures only.
  - A code hook used this way declares `event: 'forms:step:before_run'`. An HTTP gate needs no event for it:
    the step names the gate.
  - Saved with the pipeline's checks: the gate or module must exist; captures follow spec 066's limits.

## Admin UI

**Settings → Hooks** (Admins and Owners):

- Code hooks that apply to the environment: name, events, kind, priority, file. Read-only, with a line saying
  they are installed by whoever runs the server.
- HTTP gates: list, add, edit, switch off, delete, rotate the secret (shown once, with a copy button), and
  **Test**, which shows the status, the time taken and the parsed answer or the reason it was not accepted.
- The pipeline designer offers the `hook` step.

## Data

One new table, `HookGate` (organization, name, events, url, secret, timeout, failure mode, priority,
include_answers, active). Additive migration; nothing existing changes.

Backups and exports treat gates as they treat webhooks: in complete packages under `integrations`, without the
secret unless the package's level is `everything` (encrypted). A restored gate without its secret is switched
off and listed in `to_finish`.

## API coverage

Everything here is done through the API with a write key; the Admin UI adds nothing of its own.

| Capability | Route |
|---|---|
| See the contract version, every event and the kinds it takes | `GET /v2/admin/hooks/` |
| See which code hooks apply to this environment | `GET /v2/admin/hooks/` |
| Create, read, change, switch off and delete HTTP gates | `/v2/admin/hooks/gates/…` |
| Rotate a gate's secret | `POST /v2/admin/hooks/gates/{id}/rotate-secret/` |
| Send a signed sample to a gate and see its answer | `POST /v2/admin/hooks/gates/{id}/test/` |
| Be refused by a gate, with its message | Any content write, form response or review decision: `422 HOOK_REFUSED` |
| Use a hook in a form pipeline, capture its answer, branch on it | `PATCH /v2/admin/forms/{id}/` (`settings.pipeline.steps`), `POST …/pipeline/test/` |
| Read every gate decision | `GET /v2/admin/audit/?action=hooks` |

Code modules are installed on the server (`HOOKS_DIR`, `HOOKS_ENABLED`); that is deliberate and is not an API
capability.

## Not in this spec

- Hooks on media, schemas, settings, members or commerce. The event list is closed and can grow in a later
  contract version.
- **What does not run hooks, on purpose:** imports and backup restores (content that was already accepted); a
  version restored as a draft (publishing it later is gated; a version restored as published asks the publish
  gates); stock changes made by an order; form responses held as spam and partial entries. A response released
  from spam later was never shown to a hook, and a partial entry saved before a refused response stays until it
  expires. The docs say all of this.
- The one-response-per-email check uses the address the visitor sent, before any transform.
- `api/src/jobs/content/content.worker.ts` writes content with Prisma and would skip hooks. Nothing queues its
  jobs (it predates the synchronous write path); it is left as it is and noted here.
- Retrying gates, queuing gate calls, or asynchronous gates.
- A marketplace or upload of code modules through the Admin UI.

## Independent review

A separate agent that did not write the code read the whole change. It found no way across tenants, no way to
reach gate management below Admin, no leak of a secret and no fail-open path for a gate set to fail closed. It
found:

| Severity | Finding | Fixed |
|---|---|---|
| High | The publish gate was asked only on the first draft-to-published change. An edit of a live item, a draft saved over it and then published, a second language and bulk `update_fields` with `publish` all went live unchecked | Yes: `publish` fires for everything that goes live. Tests for each path |
| High | On a form response, gates and later transforms were shown the answers from **before** the transforms, while the transformed answers were stored | Yes: every hook sees the response as it stands. Test with two transforms and three gates |
| Medium | `before_unpublish` fired for a draft saved over a live item, which unpublishes nothing | Yes |
| Medium | A pipeline `hook` step sent answers to a gate with `include_answers` off, against what the docs promise; a `body` that was not an object was silently replaced by everything | Yes: such a gate gets field names unless the step designs its body; a non-object body is refused on save |
| Medium | Bulk changes of a post's tags, categories and author, the plain contact form route, and a version restored as published skipped hooks | Yes: each asks the gates. The remaining exceptions are documented |
| Medium | Background work told hooks the actor was `system`, so a gate that decides by role could be passed through a bulk operation | Yes: bulk operations and a review's approval act as the person who started them |
| Low | A restore trusted a package's gates more than the create route does (address not checked, duplicate names aborting the restore, no limit) | Yes |
| Low | A gate's invalid answer was described with the names of its own keys; the timeline and the Test route repeated them | Yes: a fixed text |
| Low | A hook's bad `seo` value failed the person's request instead of being dropped | Yes |
| Low | A visitor saw the name of the gate that refused their response | Yes: the gate's message, or a plain sentence |
| Low | A refused approval lost the gate's message; a hook step naming a missing gate was not audited | Yes |
| Low | The docs said a module "cannot read `DATABASE_URL`"; on Linux the process environment is readable through `/proc` | Text corrected |
| Low | An internal caller whose input does not pass the route's schema gets gates without the input | Logged now; the callers are draft copies |
| Low | Connection failures of a gate are told apart in the Test route (timeout, unreachable, status code) | Left: it is the route's purpose, it needs the Admin role, and the outbound guard already refuses private addresses |

## Acceptance

- [x] The 37 events are typed constants in the API and the client package, and a test keeps them equal
- [x] Order: transforms by priority then name, then gates by priority then name
- [x] A gate that refuses: nothing written, `422 HOOK_REFUSED` with its message; in bulk, scheduling and workflow the item fails with the message
- [x] Timeouts in both failure modes
- [x] A transform cannot change identity or state, add a field the API rejects, or reach another organization
- [x] A transform that throws or returns something invalid leaves the payload unchanged
- [x] A hook that throws; a hook that never returns (the thread is ended and started again)
- [x] A slow hook does not delay an unrelated request
- [x] A code module has no environment variables and cannot change the API's objects
- [x] A listed module that cannot load stops startup with the file and reason; an unlisted file is never read
- [x] HTTP gate: signature, replay outside the window refused by the verifier, strict result schema, no redirects, outbound guard
- [x] Every gate decision is in the audit log, with no payload and no secret
- [x] The secret is shown once and never again, to anyone
- [x] Authorization matrix for gate management, in the API and in the Admin proxy
- [x] The `hook` pipeline step: captures `allow`, `message` and named values; a branch routes on them
- [x] Backups: gates travel as webhooks do
- [x] Every capability is reachable through the API alone (the table under "API coverage")
- [x] Settings → Hooks, with Test
- [x] Docs, API reference, MCP guide, CHANGELOG
- [x] Fresh-install proof
- [x] Independent review
