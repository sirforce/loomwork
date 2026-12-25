---
title: Hooks
nav: Hooks
description: Run your own code or ask your own service before content is written, a form response is stored or a review is decided, and change or refuse the action.
updated: 2026-12-19
---

[Webhooks](/docs/webhooks/) tell you what already happened. Hooks run **around** an action: they can be told about it, change what is about to be written, or refuse it.

There are two ways to write one:

- An **HTTP gate**: an address of yours that Loomwork asks, with a signed request, before an action goes ahead. Admins set gates up per environment under **Settings → Hooks**, or through the API.
- A **code hook**: a JavaScript or TypeScript file installed on the server by whoever runs it.

This page is the hook contract, **version 1**. It is public API: a change to it is a breaking change and gets a new version number.

## Events

Names are `<area>:<resource>:<stage>_<action>`.

| Area and resource | Actions | Stages |
|---|---|---|
| `content:page`, `content:post`, `content:collection_item` | `create`, `update`, `publish`, `unpublish`, `delete` | `before`, `after` |
| `forms:submission` | `create` | `before`, `after` |
| `forms:review` | `decide` | `before`, `after` |
| `forms:step` | `run` | `before` (what a pipeline's `hook` step calls) |
| `notes:note` | `create`, `resolve` | `after` (a [review note](/docs/workflow-scheduling/#review-notes) was added or resolved; the payload has its text) |
| `content:access` | `read` | `before` (a site visitor's access tags, before a read with [visitor claims](/docs/members-only-content/#rules-of-your-own-the-hook); a hook can only take tags away) |

For example `content:page:before_publish`, `content:post:after_delete`, `forms:submission:before_create`, `forms:review:before_decide`. `GET /v2/admin/hooks/` returns the full list with the kinds each event takes, and `@loomwork-cms/client` exports it as `HOOK_EVENTS`.

One write can fire more than one event, and the publish events follow what happens to what is live, not the status word in the request:

- **`publish`** fires whenever a write puts content live. That is publishing a draft, creating an item as published, and also **any change to an item that is already live**, because that change goes live too. A gate on `before_publish` therefore sees everything before it is public.
- **`unpublish`** fires when a live item stops being live.
- A **draft saved on top of a live item** (status `draft` with content) fires neither: the item stays as it is until someone publishes the draft.

So an edit of a live page fires `before_update` then `before_publish`, and publishing a draft fires the same two.

Every way of writing content goes through the hooks: the API, the Admin UI, bulk operations (including a bulk change of a post's tags, categories or author, which asks the `before_update` gates), a review's final approval, scheduled publishing, and a version restored as published (which asks the `before_publish` gates).

What does **not** run hooks, on purpose:

- **Imports and backup restores.** They put back content that was already accepted.
- **A version restored as a draft.** Nothing goes live; publishing it later is gated.
- **Stock changes made by an order.** They are bookkeeping, not editing.
- **Form responses held as spam**, and **partial entries** saved while a visitor is still filling in a form. A response a gate later refuses is not stored, but a partial entry saved before it stays until it expires; and a response released from spam later was never shown to a hook.

## Kinds

| Kind | Runs | Can | If it fails |
|---|---|---|---|
| `announce` | After the action | Nothing to the action. It is told | It is logged. The action already happened |
| `transform` | Before | Return a changed input | The input stays as it was, and the action goes on |
| `gate` | Before | Allow, or refuse with a message | It **refuses**, unless the gate is set to allow (see [failure mode](#failure-mode)) |

Transforms run first, in order of `priority` (lower first, ties by name). Then the gates run, code hooks and HTTP gates together, in the same order. Gates see the transformed input. The first refusal ends the run and **nothing is written**.

A transform is accepted only where there is something to change: `content:*:before_create`, `content:*:before_update`, `forms:submission:before_create` and `forms:review:before_decide`.

## What a hook receives

A payload and a context, both plain JSON.

```json
{
  "contract": 1,
  "id": "0b0f6a1e-…",
  "event": "content:page:before_publish",
  "environment": { "id": "…", "slug": "acme-production", "name": "Production", "tenant_id": "…" },
  "actor": { "type": "admin_user", "id": "…", "role": "EDITOR" },
  "payload": {
    "target": { "type": "page", "id": "…", "slug": "pricing", "page_type": "landing" },
    "current": { "locale": "en", "fields": { "headline": "Pricing", "legal": "" } },
    "input": { "status": "published", "locale": "en" }
  }
}
```

That is the body an HTTP gate is sent. A code hook's `handle(payload, context)` gets the same two things as arguments.

| Event | Payload |
|---|---|
| `content:*:before_create`, `before_update` | `target` and `input`: the request body the API accepted (`fields`, `status`, `locale`, `seo`, and for posts `title`, `body`, `summary` and so on). For a bulk change of a post's tags, categories or author, `input` is read-only and says what changes (`add_tags`, `remove_tags`, `add_categories` or `author_id`) |
| `content:*:before_publish`, `before_unpublish`, `before_delete` | `target`, `current` and, when a write caused it, `input`. All read-only. `current` is the item as it is stored now in the language being written; what goes live is `current` with `input` on top |
| `forms:submission:before_create` | `target: { form, form_id }`, `input: { answers, hidden }` |
| `forms:review:before_decide` | `target: { form, form_id, submission_id, step }`, `input: { decision, comment }` |
| `after_` events | `target`, and the `input` that was written for a create or an update |

`actor.type` is `admin_user`, `api_key`, `system` (a scheduled publish, a job) or `visitor` (someone filling in a form). There is no email address in the context: a hook gets the person's id and role.

A hook receives nothing else. No API key, no secret, no database access, and no way to name another environment: the action's environment comes from the request and is never read back from a hook.

## What a hook answers

- A **gate** answers `{ "allow": true }` or `{ "allow": false, "message": "Add the legal line before publishing." }`. The message is shown to the person as plain text, up to 500 characters.
- A **transform** returns the new `input`.
- An **announce** hook returns nothing.

An HTTP gate may also send `"patch"`: an object merged into `input` (one level deeper for `fields` and `answers`). The answer is checked strictly. An unknown key, a wrong type or a message that is too long is not an answer, and counts as a failure.

### What a hook may change

A changed input, from a transform or a patch, is checked exactly as the original was:

1. It is parsed with the same schema the API route uses, strictly: a field the API does not know is refused.
2. Identity and state cannot change: `slug`, `page_type`, `key`, `locale`, `status`, `author`, a review's `decision`, a response's `hidden` values. A hook cannot publish, move or re-home anything.
3. Changed form answers are validated again against the form, as a visitor's are.

A result that fails any check is dropped whole. The input stays as it was, the failure is logged and audited, and the action goes on. Use a gate, not a transform, when the answer should be "no".

### When a gate refuses

The action answers `422`:

```json
{ "status": 422, "code": "HOOK_REFUSED", "message": "Add the legal line before publishing.",
  "details": { "hook": "legal-line", "event": "content:page:before_publish" } }
```

In the background the same refusal is the item's failure: a bulk operation's item fails with the message, a scheduled publish ends as "could not run" and says why on the schedule and in the audit log (the message your gate returns is shown on the item's Schedule card to everyone who can open the item, so write it for editors; a gate that did not answer or could not be reached is asked again each minute for about half an hour before the schedule gives up), and a review whose final approval cannot publish reports the message in `publish_error`.

Background work is done as the person who started it: a gate asked by a bulk operation or a review's approval is told that person, not `system`. `system` is a scheduled publish or a job nobody started by hand.

A site visitor whose form response is refused sees the gate's `message` when it gave one, and otherwise a plain sentence. The names of your hooks are never shown to visitors.

## HTTP gates

**Settings → Hooks** (Admins and Owners), or the API:

| Field | |
|---|---|
| `name` | Unique in the environment |
| `events` | One or more `before_` events. Leave empty for a gate that only a form pipeline's hook step calls |
| `url` | `https` in production. Private addresses are refused unless `OUTBOUND_ALLOWED_HOSTS` names them, and `WEBHOOK_ALLOWED_HOSTS`, when set, is the complete list of hosts allowed |
| `timeout_ms` | 2000 by default, 10000 at most |
| `fail_mode` | `closed` (default) or `open`. See below |
| `priority` | 100 by default. Lower runs first |
| `include_answers` | Forms events only: send respondents' answers. Off by default, because answers are personal data; without it the gate is told which fields were answered (`input.fields`), not what was said |
| `is_active` | Switch it off without deleting it |

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/hooks/gates/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "name": "Legal sign-off", "events": ["content:page:before_publish"], "url": "https://example.com/loomwork/gate" }'
# 201. The reply has "secret": "lwh_…", this once.
```

| Route | |
|---|---|
| `GET /v2/admin/hooks/` | The contract version, every event with its kinds, the code hooks that apply to this environment, and the gates |
| `POST /v2/admin/hooks/gates/` | Create. The reply holds the `secret`, once |
| `GET`, `PATCH`, `DELETE /v2/admin/hooks/gates/{id}/` | Read, change, delete. A read never includes the secret |
| `POST /v2/admin/hooks/gates/{id}/rotate-secret/` | A new secret, shown once. The old one stops working at once |
| `POST /v2/admin/hooks/gates/{id}/test/` | Sends a signed sample and reports the status, the time taken and the answer, or why it was not accepted. Changes nothing |

All of them need a write key and the Admin role.

### Verifying a request

Each request carries `X-Loomwork-Event`, `X-Loomwork-Hook` (the gate's id), `X-Loomwork-Delivery`, `X-Loomwork-Timestamp` (seconds) and `X-Loomwork-Signature`: `sha256=` followed by the HMAC-SHA256 of `"<timestamp>.<raw body>"` with the gate's secret. It is the same signature webhooks use.

```ts
import { verifyHookSignature, type HookRequestBody } from '@loomwork-cms/client';

export async function POST(request: Request) {
  const raw = await request.text(); // the raw body, exactly as received
  if (!(await verifyHookSignature(raw, request.headers, process.env.LOOMWORK_GATE_SECRET!))) {
    return new Response('Bad signature', { status: 401 });
  }
  const { event, payload } = JSON.parse(raw) as HookRequestBody;
  const fields = { ...(payload as any).current?.fields, ...payload.input?.fields };
  if (event === 'content:page:before_publish' && !String(fields.legal ?? '').trim()) {
    return Response.json({ allow: false, message: 'Add the legal line before publishing.' });
  }
  return Response.json({ allow: true });
}
```

`verifyHookSignature` also refuses a timestamp more than five minutes from now, so a request that was captured cannot be sent again later.

Answer with a `2xx` and JSON. Redirects are not followed, there is one attempt and no retry, and an answer larger than 64 KB is not read.

### Failure mode

A gate is in the path of a person's click, so it gets one attempt inside its timeout.

- **`closed`** (the default): if the gate times out, cannot be reached, answers with an error or sends something that is not a valid answer, the action is **refused**, with a message that says the gate could not be asked.
- **`open`**: the action goes ahead. Choose this only for a gate you would rather skip than have block work, because while it is down nothing is checked.

Every gate decision is in the [audit log](/docs/audit-log/): `hooks.gate.allowed`, `hooks.gate.refused` and `hooks.gate.failed` (with the failure mode and what it led to), with the hook's name, the event, how long it took and who acted. Never the payload and never the secret.

## Code hooks

Files in the folder `HOOKS_DIR`, loaded when the API and the job worker start, and **only if named** in `HOOKS_ENABLED`:

```bash
HOOKS_DIR=/srv/loomwork/hooks
HOOKS_ENABLED=legal-line.mjs,tidy-phone.mjs
HOOKS_TIMEOUT_MS=2000   # the default for hooks that set none; at most 10000
```

A file that is in the folder and not in the list is never read. With the root `docker-compose.yml`, `./samples/hooks` is mounted at `/hooks` (change it with `HOOKS_PATH`), so `HOOKS_ENABLED=legal-line.mjs docker compose up` runs the example below.

`.js` and `.mjs` files always work. `.ts` (and `.mts`) files work when the Node that runs the API can load TypeScript itself (Node 22.18 or later); otherwise startup stops and says so.

```js
// legal-line.mjs
export const hooks = [
  {
    name: 'legal-line',                     // unique in the installation
    event: 'content:page:before_publish',   // or events: [...]
    kind: 'gate',
    priority: 10,                           // default 100
    timeout_ms: 2000,                       // default 2000, at most 10000
    // environments: ['<environment id>'],  // default: every environment
    handle(payload, context) {
      const fields = { ...payload.current?.fields, ...payload.input?.fields };
      if (!('legal' in fields)) return { allow: true };
      if (!String(fields.legal ?? '').trim()) return { allow: false, message: 'Add the legal line before publishing this page.' };
      return { allow: true };
    },
  },
];
```

`@loomwork-cms/client` has the types (`HookDefinition`, `HookPayload`, `HookContext`, `GateResult`). `samples/hooks/` in the repository has three working examples.

What to know before installing one:

- **A hook that is named and cannot be loaded stops the API and the worker from starting**, with the file and the reason: an unknown event, a kind the event does not take, a name used twice, no `handle`. A gate that silently did not load would be a control that silently stopped working.
- **Each file runs in its own thread, with no environment variables** and a memory limit. `process.env` is empty, so a hook is not handed `DATABASE_URL` or a key, and it gets copies of what it is told, so it cannot change Loomwork's own objects.
- **A call that passes its timeout ends the thread**, which starts again for the next call. That is how a hook that loops forever is stopped, and why a slow hook does not hold up other requests. A code gate that does not answer refuses the action. Other calls that were waiting on the same file at that moment fail with it (gates refuse, transforms are skipped), so keep hooks fast.
- This contains mistakes. It is **not a sandbox** against hostile code: a hook can still use the network and read files the server can read (on Linux that includes the process's own environment through `/proc`). Install only code you trust, as you would any dependency.
- Code hooks are listed read-only under Settings → Hooks. Installing one is done on the server on purpose and is not possible through the API or the Admin UI.

## Hooks in a form pipeline

A [form pipeline](/docs/forms/) has a `hook` step: it asks one HTTP gate (by id) or one code hook (by name) about the response and gives the answer to the steps after it.

```json
{ "id": "credit", "type": "hook", "name": "Credit check",
  "config": { "gate": "<gate id>", "body": { "email": "{email}", "guests": "{guests}" }, "capture": { "tier": "customer.tier" } } }
```

- It always gives `allow` (true or false) and `message`: `{steps.credit.output.allow}`, `{steps.credit.output.message}`. Follow it with a `branch` step that routes on `$steps.credit.output.allow`.
- `capture` reads more values from the `patch` object of the answer, with the same paths and limits as a webhook step. The patch changes nothing in the response.
- A refusal does not fail the step. It is an answer.
- If the hook cannot answer, the gate's failure mode decides whether that counts as allowed or refused, and the timeline says it was not an answer. A code hook that cannot answer, or a gate that has been deleted or switched off, counts as refused.
- **Answers are personal data.** A gate that is not set to receive answers (`include_answers`) is sent `{ fields, outputs }`: the names of the answered fields, not what was said. Design a `body` to send exactly the values the gate needs.
- A code hook used this way declares `event: 'forms:step:before_run'`. An HTTP gate needs no event for it, because the step names the gate.
- `body` is optional and must be an object. Without it a code hook, or a gate set to receive answers, is sent `{ answers, hidden, outputs }`.

## Backups

HTTP gates travel in complete backups the way webhooks do: never with their signing secret, unless the backup's level is `everything` (encrypted). Restored into the same environment they are set back as they were; a gate that had been deleted comes back switched off with a new secret when the backup holds none. Restored into another environment they arrive switched off, each with a new secret, and that environment's own gates are not touched. See [Backups](/docs/backups/).
