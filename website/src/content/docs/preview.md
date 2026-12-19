---
title: Preview mode
description: Show editors unpublished drafts on your real site with preview=1, keep draft access server-side, and share preview links with reviewers.
updated: 2026-12-18
---

Editors want to see a draft on the real site, in the real design, before it goes live. Loomwork supports this in two ways.

## Drafts with `preview=1`

Add `preview=1` to a read **made with a write key** and the API returns the latest draft instead of the published version. Read keys are published-only: a read key with `preview=1` gets `403`.

```bash
curl "$LOOMWORK_API_URL/v2/posts/cold-brew/?preview=1" -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN"
```

With the clients, create a separate preview client with a write key (server-side only):

```ts
const previewCms = createClient({ baseUrl, token: process.env.LOOMWORK_WRITE_TOKEN!, preview: true });
const draft = await previewCms.posts.get('cold-brew');
```

```csharp
var draft = await cms.Posts.GetAsync("cold-brew", new ReadOptions { Preview = true });
```

> **Keep draft access on the server.** Drafts need a write key, and write keys must never reach the browser. Call the API with `preview=1` only from server code that has checked who is asking (for example, your draft-mode route).

## Draft mode in your framework

The usual pattern:

1. Add a preview route to your site, for example `/api/preview?secret=…&slug=…`.
2. Check the secret, then turn on your framework's draft mode (a cookie). In Next.js that's `(await draftMode()).enable()`.
3. Redirect to the page. While draft mode is on, fetch with `preview: true` and skip caches.
4. Add an exit route that turns draft mode off.

```ts
// app/api/preview/route.ts (Next.js)
import { draftMode } from 'next/headers';
import { redirect } from 'next/navigation';

export async function GET(req: Request) {
  const url = new URL(req.url);
  if (url.searchParams.get('secret') !== process.env.PREVIEW_SECRET) {
    return new Response('Invalid secret', { status: 401 });
  }
  (await draftMode()).enable();
  redirect(`/blog/${url.searchParams.get('slug') ?? ''}`);
}
```

```ts
// In a page
import { draftMode } from 'next/headers';
const { isEnabled } = await draftMode();
const post = await cms.posts.get(slug, { preview: isEnabled });
```

## Shareable preview links

A preview link shows one item's draft to people who have no account: a client, a legal reviewer, a board.

| `access_type` | Who can open it |
|---------------|-----------------|
| `public` | Anyone with the link. Add a `password` to require one |
| `email_allowlist` | The listed addresses, each proved with a 6-digit code sent by email. Needs email configured on the API (`RESEND_API_KEY`, `FORMS_FROM`) |
| `login_required` | Signed-in members of the environment, through the Admin UI |

Making and managing links needs a **write key**: Editors make and delete them, Viewers can see them.

```bash
curl -X POST "$LOOMWORK_API_URL/v2/content/page/$PAGE_ID/preview/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "access_type": "email_allowlist", "allowed_emails": ["reviewer@partner.example"], "expires_in_days": 14, "title": "For review" }'
# → { "data": { "id": "...", "preview_url": "https://api.example.com/preview/<token>", ... } }
```

| Route | Purpose |
|-------|---------|
| `POST /v2/content/{type}/{id}/preview/` | Make a link. Options: `password`, `expires_in_days` (1 to 90, default 7), `version_number`, `locale`, `title`, `message` |
| `GET /v2/content/{type}/{id}/preview/` | The item's links (`?include_expired=true` for old ones) |
| `GET /v2/preview/{id}/` | One link, with who viewed it and their feedback |
| `GET /v2/preview/{id}/content/` | The content, for a signed-in member (how `login_required` links open) |
| `DELETE /v2/preview/{id}/` | Delete it. The link stops working at once |

**Opening a link** needs no key. A preview page (yours, or one you build) calls:

| Route | Purpose |
|-------|---------|
| `GET /preview/{token}` | The content. `401` says what is still needed in `details.needs`: `password`, `email_verification` or `login` |
| `POST /preview/{token}/verify-email/` | `{ "email" }`: sends a code if the address is on the list. The answer is the same either way |
| `POST /preview/{token}/verify-code/` | `{ "email", "code" }`: returns `pass` |
| `POST /preview/{token}/feedback/` | `{ "feedback": "approved" \| "changes_requested" \| "neutral", "comment" }` |

Send the link's password as `X-Preview-Password` and the pass as `X-Preview-Pass`. Ten wrong passwords in a row lock a link for fifteen minutes (`429`). A code works once, for ten minutes and five attempts; an address can ask for three codes in ten minutes, and is stopped for the day after fifteen wrong codes. An unknown link answers `404` and an expired one `410`. Responses are marked `no-store` and `noindex`.

What is kept with a link: the time of each view (the first 2,000; after that only the count), the verified address when there is one, and feedback. Link passwords and codes are stored only as hashes, and a link's token is never written to the request log or the audit log. Asking for a code, checking one and leaving feedback are recorded in the environment's [audit log](/docs/audit-log/) like any other change, with the caller's IP address and browser, under that log's retention.
