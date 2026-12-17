---
title: Preview mode
description: Show editors unpublished drafts on your real site with preview=1, keep draft access server-side, and share preview links with reviewers.
updated: 2026-12-16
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

Preview links let people outside the team review a draft without an account. A link can be:

- **public**: anyone with the link;
- **login required**: tenant members only;
- **email allowlist**: listed addresses, confirmed with a 6-digit code sent by email.

Links can expire, can pin a specific version, and can collect feedback (approve, request changes or comment) that feeds into [workflow](/docs/workflow-scheduling/).

> **In development.** The preview link service and its routes (`/v2/content/{type}/{id}/preview/`, `/v2/preview/{id}/` and the public `/preview/{token}` page) exist in the API, but authentication for managing links and the Admin UI screens for sharing them are still being finished.
