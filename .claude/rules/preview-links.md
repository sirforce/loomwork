---
paths:
  - "api/src/modules/preview/**"
  - "admin/src/app/preview/**"
  - "admin/src/lib/preview-page/**"
  - "admin/src/components/preview-page/**"
  - "admin/src/lib/content-previews.ts"
  - "admin/src/components/content/preview-links-card.tsx"
  - "admin/src/middleware.ts"
---

# Preview links (specs 016, 051; spec 083, step 3)

A preview link shows one item's draft to someone without an account. Its token is its secret.

- **The public preview page** (`admin/src/app/preview/[token]/`) is the only page of the Admin UI that shows tenant
  content without a session. What counts as one of its addresses is `previewPath()` in
  `admin/src/lib/preview-page/paths.ts`, exactly: the page, `unlock`, `code`, `verify`, `feedback`, `sign-in`, and
  `/preview/return`. The middleware lets only those through and marks every answer (`previewPageHeaders`:
  no-store, no-referrer, noindex, DENY, its own tighter CSP). **Do not add `/preview` to `publicPaths`**, and add
  an address there only with a row in `tests/unit/preview-page/paths.test.ts`.
- **No session, except for a team link.** `api.ts` calls only the API's public `/preview/…` routes, from the
  server, with no key. `member.ts` is the one place that reads the Admin session, and the page calls it only after
  the API has answered `needs: login`: session, then the environment of the link (asked of the API with
  `PROVISIONING_SECRET`), then the person's role there, then two-factor entry, then `POST /v2/preview/open/` with
  that environment's key and the signed identity. Keep that order: nothing of the link is shown before all of it.
- **The token goes in no address but the page's own**: not in a title, a log, an error, a `callbackUrl` (sign-in
  goes by the sealed `lw-preview-return` cookie), or an API path that is not redacted (`/v2/preview/open/` and the
  internal look-up take it in the body; `api/src/shared/logging/redact.ts` covers `/preview/<token>`).
- **What a reviewer has shown** (password, or the pass for an emailed code) is in the cookie `lw-preview`: sealed
  with a key made from `BETTER_AUTH_SECRET` and bound to the token, HttpOnly, Secure (unless the Admin UI is on
  plain http), SameSite=Strict, `Path=/preview/<token>`, twelve hours at most (`seal.ts`). A password is stored
  only after `POST /preview/:token/unlock/` said it is right: a wrong one sent on every visit would lock the link.
- **The four actions are POSTs of JSON from the same origin** (`allowPreviewRequest`, in the middleware and again
  in `action.ts`). That is the whole CSRF defence; they need and use no Admin cookie.
- **Content is text.** `view.ts` turns fields into lines with `linesOf` (the History view's; a change there shows
  in both). No stored markup into the DOM, no stored address as `href` (where a link leads is said in words); a
  reference is "A linked page"/"A linked item", never a slug or a title (`anonymousReferences`); a picture is
  loaded only from under the media address this server is configured with (`mediaBases`: address and folder, not
  the API's origin), and the page's CSP says the same. The API sends `model` (keys, labels, types, options of the
  item's fields: `previewModel`, an allow-list of keys) so the page can name fields.
- **Before the link has let someone in, the page says nothing** about the item, the team or who sent it: the
  gates, the sign-in prompt and every closed state. `preview.from` (the maker's display name, sent by the card as
  `from_name`; never an address) is shown only with the content. Titles are per state and never hold the token.
- **The address of a link** is `previewAddress()`: `PREVIEW_BASE_URL`, else `<ADMIN_PUBLIC_URL>/preview`, else the
  API's own `/preview` (JSON; `opens: 'data'`). Server settings only: never a tenant's or a request's value.
  The API withholds `preview_url` from a reader below Editor (`format(link, reader)`); pass the reader on every
  new read.
- **A reviewer is an address**, and limits and locks are per reviewer. The preview page names the reviewer's
  address in `X-Loomwork-Visitor`, signed with `PROVISIONING_SECRET` (`api/src/modules/preview/visitor.ts`); it
  reads the address as the entry of `X-Forwarded-For` that is `ADMIN_TRUSTED_PROXY_HOPS` from the right
  (`visitorOf`), and names nobody when that is unset. **Never read the leftmost entry**: the caller writes it.
  Unsigned, the API uses the sender's address (the Admin UI's, shared by all).
- **Guesses are counted before they are compared** (`takeGuess`, table `PreviewGuess`, by a keyed hash of the
  reviewer): a conditional increment, so guesses sent at once cannot share a turn. Ten wrong passwords, or ten
  wrong codes, in a row lock that reviewer for fifteen minutes and nobody else; a hundred wrong passwords from
  everyone lock the link (`LINK_PASSWORD_FAILURES`). A code's five tries, and the 15-a-day stop, are counted
  against the reviewer who asked for the code; a reviewer's new code ends only their own older ones. Codes sent:
  3 per reviewer, address and link in ten minutes, 10 a day per address, 100 a day per link.
- `verify-email` answers before it does anything (`afterAnswer`): neither the answer nor its timing says whether
  an address is listed. Tests wait with `previewService.settled()`.
- **Responses**: one per verified address or team member. An anonymous one answers `response_id`; the page keeps
  it in the sealed cookie and sends it back to replace that response (the API replaces only an anonymous
  response of the same link). A name an anonymous reviewer gives is stored as typed and shown as not checked.
- **Viewers** get no address, no list of people, and views without who or what was written (`format`,
  `formatView(view, hidden)`); pass the reader on every new read.
- **A link of a trashed item** answers 404 everywhere (`open()`, `answers()` for the code routes,
  `environmentOfTeamLink`), and again once the item is restored.
- A pinned version is checked per language when the link is made (`localeFor`); a password is refused on
  `login_required`; `GET /v2/preview/:id/content/` (no password asked) is Editor and above.
- Audit: `preview.link.created` carries the kind, `protected`, the number of people; never addresses, the
  password or the token. New public routes go in `PUBLIC_ROUTES` and `AUDIT_ROUTES` with `sensitivePath`.
- Admin card: `preview-links-card.tsx` (three rows, the rest in a dialog; what is done in that dialog is said in
  it), words and checks in `admin/src/lib/content-previews.ts`. What links open and whether team links can be
  made come from the list's `meta`, so the dialog is right before the first link exists. Focus returns to the opener by its `data-action` name, not by what had
  focus (a click does not focus a button in Safari).
- Known gap: the page's CSP keeps `'unsafe-inline'` for scripts (the framework's start-up scripts; the app has
  no nonce). Nothing stored is put into the document as markup, so this is a missing second line, not a hole.
- Not built: titles of referenced items for a reviewer (only ever "A linked page"), an environment-wide list of links, changing or extending a link, a preview on the tenant's own site
  (question 9, option c), `workflow_stage_id` (stored, without effect).
