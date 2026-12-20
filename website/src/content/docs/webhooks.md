---
title: Webhooks and revalidation
nav: Webhooks and revalidation
description: Get signed HTTP callbacks when content changes, verify them, and use them to revalidate pages or trigger static rebuilds.
updated: 2026-12-17
---

Webhooks tell your site when content changes, so it can refresh a cache, revalidate a page or start a rebuild. A webhook reports what already happened; to change or refuse an action before it happens, use a [hook](/docs/hooks/).

> Every create, update and delete of a page, post or collection item queues a delivery to each active webhook subscribed to that event (`page.published`, `page.unpublished`, `page.deleted`, `post.published`, `post.draft`, `collection_item.published`, …, or the `*.all` events). Deliveries are signed, retried with backoff and recorded in the delivery history; use **Test** in the Admin UI to check an endpoint.

## Create a webhook

In the Admin UI, open **Settings → Webhooks** and add the URL and the events you want. Or use the API as an environment Owner or Admin (or with a write key):

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/webhooks" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Revalidate production site",
    "url": "https://www.example.com/api/revalidate",
    "events": ["page.all", "post.all", "collection_item.all"],
    "secret": "a-long-random-string"
  }'
```

Webhooks belong to one environment, like everything else.

## Events

| Content | Events |
|---------|--------|
| Pages | `page.published`, `page.draft`, `page.unpublished`, `page.deleted`, `page.all` |
| Posts | `post.published`, `post.draft`, `post.deleted`, `post.all` |
| Collection items | `collection_item.published`, `collection_item.draft`, `collection_item.unpublished`, `collection_item.deleted`, `collection_item.all` |
| Media | `media.video_uploaded` |
| Review workflow | `workflow.started`, `workflow.stage_changed` (moved, returned for changes or reassigned), `workflow.approved`, `workflow.rejected`, `workflow.cancelled`, `workflow.all` |
| Forms | `form.submission.created`, `form.submission.updated`, `form.submission.status_changed`, `form.submission.disposition_set`, `form.submission.assigned`, `form.submission.review_requested`, `form.submission.approved`, `form.submission.rejected`, `form.submission.decided`, `form.submission.changes_requested`, `form.submission.note_added`, `form.pipeline.step_failed`, `form.published`, `form.closed`, `form.all` (see [Form events](#form-events) and [Forms](/docs/forms/)) |
| Environments | `environment.synced`: content arrived by a sync from another environment. One per run that changed something, with the source, how it arrived, counts and the kinds that changed; never content. See [Copy and sync](/docs/copy-and-sync/) |
| Review notes | `note.created`, `note.resolved`, `note.all` (the note's id, type, status and what it is on, the item and who acted; never its text or who was mentioned. See [Review notes](/docs/workflow-scheduling/#review-notes)) |
| Orders | `order.created`, `order.paid`, `order.failed`, `order.refunded`, `order.canceled`, `order.fulfilled`, `order.all` (see [Orders](/docs/orders/#order-webhooks)) |

## Delivery

Each delivery is a `POST` with a JSON body:

```json
{
  "event": "post.published",
  "timestamp": "2026-12-16T10:00:00.000Z",
  "data": {
    "slug": "cold-brew"
  }
}
```

`data` identifies the item: a slug for pages and posts (pages also carry the page type), a collection key and id for collection items. Fetch the item from the delivery API if you need more than that.

and these headers:

| Header | Value |
|--------|-------|
| `X-CMS-Event` | The event name |
| `X-CMS-Timestamp` | Unix time in seconds |
| `X-CMS-Signature` | `sha256=` and the hex HMAC-SHA256 of `{timestamp}.{body}` with your secret (when a secret is set) |
| `X-Loomwork-Event`, `X-Loomwork-Timestamp`, `X-Loomwork-Signature` | The same values under Loomwork names; new code should read these |
| `X-Loomwork-Delivery` | A unique id for the delivery, the same on every retry of it: use it to ignore duplicates |

The job worker makes up to five attempts with exponential backoff (1, 2, 4, 8 and 16 seconds) when your endpoint times out, can't be reached or returns a `5xx`. A `4xx` response is final and isn't retried. Respond with a `2xx` quickly and do slow work in the background. Every attempt is recorded: open the webhook to see the delivery history, or `GET /v2/admin/webhooks/{id}/deliveries`. Send a test with `POST /v2/admin/webhooks/{id}/test`.

## Verify the signature

Always verify before acting. Compare in constant time and reject old timestamps:

```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyLoomworkWebhook(body: string, headers: Headers, secret: string, toleranceSeconds = 300): boolean {
  const timestamp = Number(headers.get('x-cms-timestamp'));
  const signature = headers.get('x-cms-signature') ?? '';
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
```

Verify against the raw request body, before parsing JSON.

## Form events

Forms (the form builder) send their own events. Each one fires where the change happens: a respondent submitting,
the processing pipeline, an editor changing a response in the inbox (one or many at once), a review decision, a
note, or publishing and closing a form.

| Event | When |
|-------|------|
| `form.submission.created` | A response was received (spam is never sent) |
| `form.submission.updated` | An editor changed a response (status, disposition, assignee, tags, due date, spam), or a review was decided |
| `form.submission.status_changed` | The status changed (by an editor or a pipeline step) |
| `form.submission.disposition_set` | The disposition changed |
| `form.submission.assigned` | The assignee changed (including round-robin assignment) |
| `form.submission.review_requested` | The pipeline reached a review step and is waiting for a person |
| `form.submission.approved`, `form.submission.rejected` | A review step ended approved or rejected |
| `form.submission.decided` | A review step ended, with any outcome (the outcome is in `change.to`) |
| `form.submission.changes_requested` | A reviewer sent a response back to its respondent |
| `form.submission.note_added` | Someone added a note |
| `form.pipeline.step_failed` | A pipeline step failed (an email that could not be sent, a webhook step that kept failing) |
| `form.published`, `form.closed` | A form was published (a new version) or closed |
| `form.all` | All of the above |

Every form event has the same body:

```json
{
  "event": "form.submission.status_changed",
  "occurred_at": "2026-12-17T10:00:00.000Z",
  "timestamp": "2026-12-17T10:00:00.000Z",
  "form": { "id": "cm4…", "key": "catering-inquiry", "name": "Catering and private events" },
  "submission": {
    "id": "cm5…",
    "status": "quoted",
    "disposition": null,
    "assignee": "events@example.com",
    "tags": ["large-party"],
    "score": 80,
    "created": "2026-12-17T09:58:12.000Z"
  },
  "change": { "field": "status", "from": "new", "to": "quoted" },
  "actor": { "type": "user", "id": "sam@example.com", "label": "sam@example.com" }
}
```

- `submission` is `null` for `form.published` and `form.closed`.
- `change` is set when one field changed (`status`, `disposition`, `assignee`, `published_version`, …), else `null`.
- `actor.type` is `user` (an Admin UI user), `api_key`, `system` (the pipeline) or `respondent`.
- **Answers are personal data, so they are left out by default.** To receive them, create the webhook with
  `"include_answers": true`; `submission.answers` and `submission.hidden` are then added to every form event.

```bash
curl -X POST "$LOOMWORK_API_URL/v2/admin/webhooks" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "name": "CRM", "url": "https://crm.example.com/loomwork", "events": ["form.all"], "secret": "a-long-random-string", "include_answers": true }'
```

Delivery, signatures, retries and the delivery history work as for content events above.

### Pipeline webhook steps

A form's processing pipeline can also have **webhook steps**. They are part of the form, not subscriptions:

| | Webhook subscription (`form.*` events) | Pipeline webhook step |
|---|---|---|
| Set up in | Settings → Webhooks, for the whole environment | The form's pipeline designer |
| Fires | On every event it subscribes to | When the pipeline reaches the step (and its `when` condition passes) |
| Event | `form.submission.*`, `form.published`, … | `form.pipeline.webhook` |
| Answers | Only with `include_answers: true` on the webhook | Only when the step's `include` lists `"answers"` (`"meta"` adds page, referrer and UTM values) |
| Retries | The job queue, with backoff; delivery history per webhook | Four attempts with backoff, then (with the job queue) up to three more retries of the step; every attempt is on the submission's timeline (`webhook_sent` / `webhook_failed`) |

A step can also design its own request: an address with [variables](/docs/forms/#variables) after the host, its
own headers, a JSON `body` in place of the envelope below, and `capture` to keep values from the receiver's answer
for later steps ([step outputs](/docs/forms/#step-outputs)). The signature, when the step has a secret, is over
the body that is sent.

A form can have as many webhook steps as it needs, each with its own URL, secret and condition, and they work after
review steps and inside branches (for example: send qualified leads to the CRM after a reviewer approves them, and
every response to a chat channel without answers). The body is the same envelope, with `"event":
"form.pipeline.webhook"`, `"change": null`, the pipeline as the actor and the step:

```json
{
  "event": "form.pipeline.webhook",
  "occurred_at": "2026-12-17T10:00:00.000Z",
  "form": { "id": "cm4…", "key": "project-brief", "name": "Project brief" },
  "submission": { "id": "cm5…", "status": "proposal", "disposition": "qualified", "assignee": null, "tags": ["partner-approved"], "score": 75, "created": "2026-12-17T09:58:12.000Z", "answers": { "company": "Fictional Co" } },
  "change": null,
  "actor": { "type": "system", "id": "pipeline", "label": "Pipeline" },
  "step": { "id": "crm", "name": "Send to the CRM" }
}
```

It carries `X-Loomwork-Event`, `X-Loomwork-Delivery`, `X-Loomwork-Timestamp` and, when the step has a secret,
`X-Loomwork-Signature` (the same HMAC-SHA256 scheme). A failed step is recorded and the pipeline goes on, unless
the step is marked `required`.

### Verify a form webhook

Node:

```ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyLoomwork(body: string, headers: Headers, secret: string, toleranceSeconds = 300): boolean {
  const timestamp = Number(headers.get('x-loomwork-timestamp'));
  const signature = headers.get('x-loomwork-signature') ?? '';
  if (!timestamp || Math.abs(Date.now() / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}
```

C# (ASP.NET Core):

```csharp
using System.Security.Cryptography;
using System.Text;

public static bool VerifyLoomwork(string body, IHeaderDictionary headers, string secret, int toleranceSeconds = 300)
{
    if (!long.TryParse(headers["X-Loomwork-Timestamp"], out var timestamp)) return false;
    if (Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - timestamp) > toleranceSeconds) return false;
    using var hmac = new HMACSHA256(Encoding.UTF8.GetBytes(secret));
    var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes($"{timestamp}.{body}"));
    var expected = "sha256=" + Convert.ToHexString(hash).ToLowerInvariant();
    var given = headers["X-Loomwork-Signature"].ToString();
    return CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(expected), Encoding.UTF8.GetBytes(given));
}
```

Read the raw body before deserializing (in ASP.NET Core, `EnableBuffering()` and a `StreamReader`), and use
`X-Loomwork-Delivery` to skip deliveries you have already handled.

## Revalidate a Next.js site

```ts
// app/api/revalidate/route.ts
import { revalidatePath, revalidateTag } from 'next/cache';
import { verifyLoomworkWebhook } from '@/lib/webhooks';

export async function POST(req: Request) {
  const body = await req.text();
  if (!verifyLoomworkWebhook(body, req.headers, process.env.LOOMWORK_WEBHOOK_SECRET!)) {
    return new Response('Invalid signature', { status: 401 });
  }
  const { event, data } = JSON.parse(body);
  if (event.startsWith('post.')) revalidatePath(`/blog/${data.slug}`);
  revalidateTag('loomwork');
  return Response.json({ ok: true });
}
```

## Rebuild a static site

For fully static sites, point the webhook at your host's build hook URL. Most static hosts give you one per site. Static hosts can't verify the signature, so use a hard-to-guess hook URL and subscribe only to `*.published`, `*.unpublished` and `*.deleted` events to avoid rebuilding on every draft save.
