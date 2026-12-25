---
title: Preview mode
description: Show editors drafts on your real site with preview=1, and share a draft with reviewers through preview links that open a preview page.
updated: 2026-12-24
---

**Editors:** to send a draft to a client or a reviewer from the Admin UI, go to [Shareable preview links](#shareable-preview-links).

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

A preview link shows one item's draft to people who have no account: a client, a legal reviewer, a board. It opens a **preview page** of the Admin UI, at `/preview/<token>`: a plain page that says it is a preview and not the site, shows the item's fields as text, and takes the reviewer's response.

### In the Admin UI

The page, post and collection item editors have a **Preview links** card, under the Schedule card:

- **New preview link…** asks who may open it, an optional password (**Generate** makes one), when it expires (1, 7, 30 or 90 days; 7 unless you choose), what it shows, and an optional title and message for the reviewer. Above the button it says in a sentence what you are handing out, to whom, and until when.
- After it is made, the link is shown selected, with **Copy link**. **Nobody is emailed the link, for any kind: you send it yourself.** The address is the link's secret: whoever has it can open the preview. A password is shown only while you type it; it is never shown again, so send it separately from the link.
- Each link shows who may open it, what it shows, when it expires, how often it was opened, how many responses it has, and who made it, with **Copy link**, **Open**, **Views and responses** and **Delete**. A link you gave no title is named by its kind and the day it was made ("Link made 24 Dec").
- **Views and responses** lists each view and each response with when it was, and who it is from (see [How a response is signed](#how-a-response-is-signed)). For a list of people it also shows each person and whether they have opened the link.
- **Delete** stops the link at once; its views and responses are deleted with it.
- The card keeps the three newest links. With more, **Show all N links** opens the whole list; **Show expired links** shows the ones whose time has passed.

| Who may open it | `access_type` | What the reviewer does |
|-----------------|---------------|------------------------|
| **Anyone with the link** | `public` | Opens it. With a password: types the password first |
| **People on a list** | `email_allowlist` | Types their email address, gets a 6-digit code by email, types the code. Up to 50 addresses. You send them the link; the code is the only email they get. Needs email configured on the API (`RESEND_API_KEY`, `FORMS_FROM`); the choice is off, with the reason, where it is not |
| **Team members** | `login_required` | Signs in to the Admin UI. Anyone with a role in the link's environment can open it, and the view is recorded under their name. Takes no password |

**What it shows.** *The newest draft* is whatever is saved when the link is opened: later changes show too. *One version* stays as it is, whatever is saved later; the dialog offers the newest twenty versions (the API takes any `version_number` the item has). Version numbers count per language, so a pinned link is always for one language.

**Who it is from.** A reviewer is told the name of the person who made the link ("Message from Ada Lovelace"), never their email address, and only after the link has let them in. Before that (while it asks for a password, a code or a sign-in, and when it is expired or does not work) the page says nothing about the item, the team or who sent it.

**Members-only content.** A preview link shows the one item it was made for, whatever its [access](/docs/members-only-content/): the dialog says so before you make the link.

**The trash.** The links of an item in the trash stop working, and work again if the item is restored.

**Roles.** Editors and above make, copy and delete links, and see who the reviewers are and what they wrote. Viewers see that links exist, their settings, how often each was opened and the verdicts, but not the links' addresses, the people on a list, who responded or their comments: the API leaves these out for a Viewer. The read-only demo visitor sees no preview links.

### What a reviewer sees

- A banner: "This is a preview of a draft. It is not what is on the site."
- The item's title, the title and message you wrote and your name, whether it is on the site yet, which version and language they are looking at, when it was last saved, and until when the link works (in their own time zone).
- The content, field by field under the labels of your content model, **as plain text**: rich text by paragraph with its headings, a list row by row, a file by its name. Where a link in the text leads is written out ("terms (→ example.com/terms)") and is not a link. A reference to another page or item is shown as "A linked page" or "A linked item", without its name. A picture is shown only when it is in your installation's own media storage (the address in `AZURE_STORAGE_PUBLIC_URL` or `S3_PUBLIC_URL`, which the Admin UI's server must have at run time); any other is named and marked "(picture, not shown in this preview)", so opening a preview tells no third party who opened it. Fields that hold nothing are named in one line at the end.
- A response: **Looks good**, **Needs changes** or **Just a comment**, with an optional comment of up to 2,000 characters.

An expired link, and a reviewer who is locked out for a while, are told so in their own words, with the time they can try again. A deleted link, a link of an item in the trash and an address that never was a link all get the same page ("This preview link does not work"): the page does not say which.

The page is not indexed, not cached, cannot be framed, and sends no referrer. What a reviewer typed (the password, or the pass they got for their code) is kept for that one link in a cookie that scripts cannot read, that is sent only to that link's address, and that ends after twelve hours, or with the pass. The page uses no Admin session, except for a team link.

### How a response is signed

| The link is for | The response is recorded with | Changing it |
|-----------------|-------------------------------|-------------|
| Anyone with the link | No name, unless the reviewer types one in **Your name (optional)**. That name is kept as typed and shown as "name given, not checked" | The same browser replaces its own response for twelve hours; another browser, or a later visit, adds a second one |
| People on a list | The email address they proved with the code | One response per address: sending again replaces it |
| Team members | Their name (their account) | One response per person: sending again replaces it |

### Limits a reviewer can meet

- **Wrong passwords** are counted per reviewer: ten in a row lock that reviewer out of the link for fifteen minutes, and nobody else. A hundred wrong passwords from everyone together lock the link itself for fifteen minutes.
- **Codes**: a code works once, for ten minutes, and gives the reviewer who asked for it five tries. Ten wrong codes in a row stop a reviewer for fifteen minutes. A reviewer can ask for three codes for an address in ten minutes; an address is sent at most ten codes a day for one link, and a link sends at most a hundred a day. Someone else's wrong codes, or someone else asking for a code for the same address, do not use up a reviewer's tries or end their code.
- A "reviewer" is the address the request comes from. The Admin UI's preview page can only tell reviewers apart when it knows how many proxies stand in front of it: set **`ADMIN_TRUSTED_PROXY_HOPS`** on the Admin UI (`1` behind one load balancer, `2` behind a platform's edge and its gateway). Unset, every reviewer who comes through the preview page counts as one: safe, but one person's wrong passwords then make everyone wait.

### Where links open

`preview_url` in the API's answers is where a link opens, and `opens` says what is there:

| The API's settings | `preview_url` | `opens` |
|--------------------|---------------|---------|
| `PREVIEW_BASE_URL` set | `<PREVIEW_BASE_URL>/<token>`: your own preview page | `page` (or `data`, if you set it to the API's own `/preview`) |
| else `ADMIN_PUBLIC_URL` set (the Admin UI's public address, which review emails use too) | `<ADMIN_PUBLIC_URL>/preview/<token>`: the Admin UI's preview page | `page` |
| else | `<API_PUBLIC_URL>/preview/<token>`: the API's JSON | `data` |

Earlier deployment templates set `PREVIEW_BASE_URL` to the API's own `/preview`. **Remove that setting** to get the preview page (the templates in `deploy/` no longer set it). Where links open as data the card says so, and a team link cannot be made.

The preview page calls the API from the Admin UI's server (`CMS_API_URL`). When `ADMIN_TRUSTED_PROXY_HOPS` is set it names the reviewer's address to the API, signed with `PROVISIONING_SECRET`, so that each reviewer has their own rate limit and lock.

### Through the API

Making and managing links needs a **write key**.

```bash
curl -X POST "$LOOMWORK_API_URL/v2/content/page/$PAGE_ID/preview/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" -H "Content-Type: application/json" \
  -d '{ "access_type": "email_allowlist", "allowed_emails": ["reviewer@partner.example"], "expires_in_days": 14, "title": "For review" }'
# → { "data": { "id": "...", "preview_url": "https://admin.example.com/preview/<token>", "opens": "page", ... } }
```

| Route | Purpose |
|-------|---------|
| `POST /v2/content/{type}/{id}/preview/` | Make a link (Editor). Options: `password` (8 to 72 characters; not on `login_required`), `expires_in_days` (1 to 90, default 7), `version_number`, `locale`, `title`, `message`, `from_name` (who a reviewer is told it is from: a name, not an address). A version or language the item does not have is refused (`400`); with `version_number`, name `locale` when the item has more than one language |
| `GET /v2/content/{type}/{id}/preview/` | The item's links (`?include_expired=true` for old ones), each with `responses` (counts by verdict). `meta.can_email` says whether a list of people can be used, `meta.opens` and `meta.team_links` what a new link would open. A Viewer gets `preview_url: null`, `address_withheld: true` and an empty `allowed_emails` (`people_count` says how many) |
| `GET /v2/preview/{id}/` | One link, with who viewed it and their feedback. For a Viewer the views say when and the verdict only (`reviewers_hidden: true`) |
| `GET /v2/preview/{id}/content/` | The content by the link's id, without its password (Editor) |
| `POST /v2/preview/open/` | `{ "token" }`: a team link opened by a signed-in member of its environment (Viewer). What the preview page calls |
| `POST /v2/preview/open/feedback/` | `{ "token", "feedback", "comment" }`: that member's response |
| `DELETE /v2/preview/{id}/` | Delete it (Editor). The link stops working at once |

**Opening a link** needs no key. The Admin UI's preview page, or one you build, calls:

| Route | Purpose |
|-------|---------|
| `GET /preview/{token}` | The content, with `model` (the labels and types of its fields). `401` says what is still needed in `details.needs`: `password`, `email_verification` or `login` |
| `POST /preview/{token}/unlock/` | Whether the link opens with the headers sent: no content, no view counted. For a page that asks for the password first |
| `POST /preview/{token}/verify-email/` | `{ "email" }`: sends a code if the address is on the list. The answer is the same either way, and is given before the mail is sent |
| `POST /preview/{token}/verify-code/` | `{ "email", "code" }`: returns `pass` |
| `POST /preview/{token}/feedback/` | `{ "feedback": "approved" \| "changes_requested" \| "neutral", "comment", "name" }`. Answers `response_id`; send it back as `response_id` to replace that response |

Send the link's password as `X-Preview-Password` and the pass as `X-Preview-Pass`. The limits are the ones [above](#limits-a-reviewer-can-meet); a locked reviewer or link answers `429` with `details.retryAfter` (seconds). A page of your own that calls these routes from its server can name each reviewer's address as the Admin UI does (`X-Loomwork-Visitor` with `X-Loomwork-Visitor-Signature`, signed with `PROVISIONING_SECRET`); otherwise the address the request comes from is the reviewer. An unknown link, and one whose item is in the trash, answer `404`, and an expired one `410`. Responses are marked `no-store` and `noindex`.

### What is recorded

With a link: the time of each view (the first 2,000; after that only the count), the verified address or the team member when there is one, a name an anonymous reviewer chose to give, and responses. An anonymous reviewer's address and browser are not kept with the link; wrong guesses are counted against a keyed hash of the address for a day at most. Link passwords and codes are stored only as hashes, and a link's token is never written to the request log or the audit log.

In the environment's [audit log](/docs/audit-log/): making a link (what kind, whether it has a password, how many people are on its list, never the addresses or the password), deleting one, a team member opening one, and a reviewer checking a password, asking for a code, checking one and leaving a response, with the caller's IP address and browser, under that log's retention (at most 200 such entries per link in ten minutes; beyond that they are left out).
