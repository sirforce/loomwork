# 073: Members-only content for site visitors

Status: implemented. Item 8 of [065](../065-handoff-workflow-security-content.md).

## Summary

A page, post or collection item can be **restricted** to visitors who hold one of its access tags. The site signs
its visitors in however it likes, and tells the API which tags a visitor holds with a short-lived signed token
sent beside its key. Without a matching token, restricted content does not exist as far as the API's answers go:
not by its address, not in a list or a count, not in search, feeds, sitemaps, `llms.txt`, and not as a reference
from public content.

Loomwork does not sign visitors in, store them, or sell memberships. It checks a token and filters.

## Content access

Every page, post and collection item has

```json
"access": { "mode": "public", "tags": [] }
```

- `mode` is `public` (the default, and what everything is today) or `restricted`.
- `tags`: up to 20 tags, each lower-case letters, digits, `-` and `_`, at most 50 long, starting with a letter or
  digit. A restricted item is visible to a visitor who holds **any** of them. A restricted item with no tags is
  visible to no visitor (only to a preview read).
- It belongs to the item, like its status: one setting for all locales, not versioned, in force from the moment
  it is saved, whether or not the item has unpublished edits. **A save of `access` alone writes the item's row
  and nothing else:** no new version, no publish of a draft that is waiting, no version in a locale the item
  does not have.
- Set on create and update (`access` in the body of the page, post and collection item routes; leaving it out
  changes nothing; `mode` without `tags` keeps the tags there are), returned on reads (`access` on a page and a
  post, `meta.access` on a collection item) and by `GET /v2/admin/content-items/` (with an `access` filter).
- **Who may change it:** whoever may write content. The API's content write routes take a write key, as they
  always have; among the people of a tenant the Admin UI lets Editors write content and Viewers not, and that
  holds for access too. (The API's page, post and item write routes do not look at the role of a named actor.
  That is how they were before this spec; noted for Brent in the handoff.)
- A copy of an item (duplicate) has the access of the item it was copied from.
- Stored as two columns (`accessMode`, `accessTags`) on `Page`, `Post` and `CollectionItem`. The migration adds
  them with the default; no existing row changes meaning.

## Visitor claims

```
X-Loomwork-Visitor-Claims: <JWT>
```

HS256, signed by the site with the environment's visitor signing secret:

| Claim | |
|---|---|
| `sub` | the site's name for the visitor (1 to 200 characters). Never used to decide anything |
| `access` | the tags the visitor holds (at most 50) |
| `aud` | the environment's id (shown beside the secret) |
| `iat`, `exp` | whole seconds. `exp - iat` at most 900 (15 minutes); 60 seconds of clock difference allowed each way |

- **Only with a key of the same environment.** The token is checked against the secrets of the environment the
  request's read or write key belongs to, and its `aud` must be that environment. A token for another
  environment, or sent with another environment's key, is refused. A request without a key has no environment,
  and is refused for want of the key as it always was.
- **A token that is sent must be good**, on every route that takes a key. A forged, expired, mis-addressed or malformed token answers
  `401 VISITOR_CLAIMS_INVALID` with `details.reason` (`expired`, `signature`, `audience`, `algorithm`,
  `lifetime`, `not_yet_valid`, `claims`, `malformed`, or `not_configured` when the environment has no secret).
  It is never quietly ignored: a site that believes it is sending claims should learn that it is not.
  **Decision (agent):** the reason is given because the caller already holds a key of the environment, and a
  site needs to tell "expired, sign a new one" from "wrong secret".
- The algorithm is fixed. `none`, any other algorithm, a list of algorithms and a `crit` header are refused
  before anything else in the token is read.
- The token is never written to the request log or the audit log.

### The signing secret

Belongs to the environment. `lwv_` + 43 characters, made by the API, **shown once**, stored encrypted (the API's
secret box). An Admin manages it (a bare write key counts as the environment's own Admin, as elsewhere):

| Route | |
|---|---|
| `GET /v2/admin/visitor-access/` | whether there is a secret, when it was made, the last four characters, whether an old one is still accepted and until when, and the `audience` to sign for |
| `POST /v2/admin/visitor-access/secret/` | makes the first secret; `409` when there is one |
| `POST /v2/admin/visitor-access/secret/rotate/` | makes a new one; the old one keeps being accepted for `grace_hours` (default 24, 0 to 168), as a secondary key does |
| `DELETE /v2/admin/visitor-access/secret/previous/` | stops accepting the old one now |
| `DELETE /v2/admin/visitor-access/secret/` | removes both. No visitor can then see restricted content |

Each is audited, without the secret. Two changes at the same moment cannot each give out a secret of which
only one works: the second is refused (`409`). The secret is not part of packages or backups; an import or a
restore leaves the environment's secret as it is. **Decision (agent):** a backup restored into a new environment
therefore has restricted content and no secret, which fails closed: nothing restricted is visible until an Admin
makes one.

## Not found means not found

For a read without a matching claim, a restricted item is treated exactly as an item that is not published:

- its address answers the same `404` body as an address that never existed (also as Markdown);
- nothing a public item stores about it can be searched, filtered or sorted by: page search, `fields.<key>`
  filters and `fields.<key>` sorting work on the fields as the reader gets them. (Where an environment has
  restricted content, page search checks its matches again on those fields and pages afterwards, up to 1,000
  matches.)
- it is in no list, and not in `meta.count`, `next_page` or `previous_page`;
- not in page search or post search, nor in the `recent_posts` of authors, categories and tags, nor a post's
  `next_post` and `previous_post`;
- not in the product catalog, a product's related products, a quote or a checkout (its SKU is unknown);
- **references to it are removed**, at every depth and at `levels=1` too: a single reference becomes `null`, an
  entry in a list of references is dropped. (A reference to an unpublished item is left as it was stored, as
  before; the stored form of a page reference contains its slug, which is why a restricted one cannot stay.)
- the `item_count` and `page_count` a **read key** gets from the content model routes count what that read
  would list. **Decision (agent):** before this they also counted drafts and trashed items for a read key; that
  told a reader things it could not read, so it is tightened in the same change. A write key's counts are as
  they were.

**Never, with or without claims:** feeds, sitemaps, `llms.txt` and `llms-full.txt` leave restricted items out.
They are written for crawlers and are cached and served to anyone. Restricted items are always `noindex`, and
get no share card (an existing card is removed when an item becomes restricted).

**Decision (agent):** a restricted page or post whose slug changes gets no automatic redirect. Redirects are
listed to every reader, and one would name the item twice. (A redirect made while the item was public stays.)

**Who sees everything:** a read with a write key and `preview=1`, as today (the Admin UI reads that way). A
write key without `preview=1` reads as a visitor does. Routes that manage content by id (versions, schedules,
notes, bulk, the Admin lists) need a write key and are not filtered. Preview links show the one item they were
made for, whatever its access: making one is an editor's deliberate act.

**Media stays public.** A file's URL works for anyone who has it, and `GET /v2/media/` lists files to any read
key, restricted items' images included. Do not put what must stay private in an image or a download of a
restricted page. Signed media URLs are out of scope.

## Caching

- A response to a request that carried claims has `Cache-Control: private, no-store`.
- Every response to a request with a key has `Vary: X-Loomwork-Visitor-Claims`, so that a cache in front of the
  API never gives a member the public answer or the reverse.
- Responses without claims are cacheable exactly as today, and hold only public content.
- The API's own short caches (feeds) hold only output that never contains restricted items.
- **For sites:** a page rendered with claims must not be stored in a shared cache. Each starter's documentation
  says how (below).

## The hook

`content:access:before_read` (gate and transform; joins contract version 1 before it ships). Runs once for a
request that carries valid claims, before anything is read.

```json
{ "target": { "route": "/v2/pages/:pageType/:slug/", "params": { "pageType": "guide", "slug": "pricing" } },
  "visitor": { "sub": "visitor-1" },
  "input": { "tags": ["members", "gold"] } }
```

- A **transform**, or a gate's `patch`, may return fewer tags. A hook can narrow access, never widen it.
- A **gate** that refuses takes all the visitor's tags away for this request. The request is still answered,
  with public content only.
- **It never fails open (decision, agent, after review).** A transform that throws, times out, or returns
  something that is not accepted (a tag the token did not hold, an extra key), and a patch that is not
  accepted, refuse: the visitor has no tags for this request, whatever the hook's failure setting. Elsewhere a
  broken transform leaves the payload as it was, which here would hand back what the hook was there to remove
  (`strict` in the runner).
- **Limit, by decision (agent):** the hook is asked once per request and sees the route, not each item of a
  list. Asking it per item would put a network call on every row. So it decides about the visitor ("membership
  ended on the 1st"), not about single items: an item it refuses at its own address is still in lists. Items are
  told apart by tags.
- A content hook (`content:*:before_create|update`) cannot change `access`: it is protected like status.
- Calls that allow are not written to the audit log one by one (there would be one per page view); refusals
  and failures are.

## Clients, starters, MCP

- `@loomwork-cms/client`: `visitorClaims` on the client and per request (`{ visitorClaims: token }`), on every
  read; and `signVisitorClaims({ secret, audience, subject, tags, expiresInSeconds })` (Web Crypto, server
  side only).
- `Loomwork.Client`: `VisitorClaims` on `ReadOptions` and the list options, and `VisitorClaims.Sign(...)`.
- Next.js starter: a working example, off until `LOOMWORK_VISITOR_SECRET` and `LOOMWORK_VISITOR_AUDIENCE` are
  set. `/members` is a **demo** sign-in (one shared passphrase, `DEMO_MEMBER_PASSPHRASE`, 12 characters or more,
  off when unset) and a list of what the visitor's tags open; the session is a signed, HTTP-only cookie; the
  middleware sends a request that carries it to a tree rendered per request for that visitor, with nothing
  cached, while everyone else keeps the static pages. A stale cookie gets the public page. The sign-in route is
  there to be replaced.
- The other starters: documented (where to sign, where to pass the token, what not to cache).
- MCP: `access` on `create_draft`, and `set_visitor_access` (needs `confirm: true`, because it is in force at
  once). A field called `access` passed to the content tools is dropped, so it cannot open or close a post.
  The server reads as its key does, without claims.
- Admin UI: a **Visitor access** card in the three editors, saved with its own button (it is not part of a
  draft or an autosave), a **Members only** mark in the content lists, and **Settings → Visitor access** for the
  secret. The reference picker reads as an editor, so members-only items can be picked.

## Export, import, backups

`access` travels with each item in packages and backups. A package made before this says nothing of access:
new items it makes are public, and items that exist keep the access they have, in Merge and in Replace (Replace
deletes and makes again, so it remembers who could read what was restricted, and says so in its warnings). An
`access` that cannot be read is refused, never taken for public. The signing secret is as described above.

## Events and audit

- Changing an item's access is a content update: `content.<type>.updated` with `access` among the changed
  fields, the usual webhooks and hooks, and a share card check.
- Secret routes: `visitor_access.secret.created|rotated|previous_revoked|removed`.
- A refused token is a `401`, recorded as `access.denied` like any other, with the reason and without the token.

## API coverage

| Capability | Route | Key | Role |
|---|---|---|---|
| Restrict or open an item | `POST`/`PATCH`/`PUT` on pages, posts, collection items (`access`) | write | the key (Editor in the Admin UI) |
| See an item's access | the item reads (`preview=1`), `GET /v2/admin/content-items/` | write | Viewer |
| Secret status and audience | `GET /v2/admin/visitor-access/` | write | Admin |
| Make, rotate, revoke, remove the secret | the four routes above | write | Admin |
| Read as a visitor | every delivery read, with `X-Loomwork-Visitor-Claims` | read or write | none |

Everything is done through the API; the Admin UI and the MCP tools call these routes.

## Tests

- Claims: forged, expired, wrong audience, wrong algorithm, over-long life, malformed (unit); through the
  routes: another environment's token, this environment's token with another environment's key, no secret,
  after rotation (old and new), after the grace period, after removal.
- **An enumeration of delivery routes:** every `GET` route (and the two commerce `POST`s that return content)
  that a read key may call is requested with content that holds a marker string in a restricted item, and the
  marker must be in no answer. A route the test has no request for fails it, so a new route cannot be added
  without deciding.
- Lists, counts, search, taxonomies, next and previous, references at each depth and at `levels=1`, catalog,
  quote, checkout, feeds, sitemaps, `llms.txt`, Markdown, share cards, `noindex`.
- Cache headers with and without claims.
- The authorization matrix for the secret routes and for setting `access`; route inventory; audit without
  secrets; export, import and backup round trips; the hook (narrowing, widening refused, refusal, failure).

## Known limits

- A redirect made while an item was public stays listed after the item is restricted.
- Feeds, sitemaps and the llms files are served `max-age=300`: a copy already fetched can hold, for up to five
  minutes downstream, a post that has just been restricted. The API's own feed cache is cleared when a post
  changes.
- A visitor who may read an item sees all its tags.
- The secret is sealed with the installation's `COMMERCE_SECRET_KEY`; if that changes, tokens are refused as
  `not_configured` (and the API logs why) until a new secret is made.
- The route sweep in the tests covers `GET` routes and the two commerce `POST`s. A new `POST` route that returns
  content to a read key has to be added to it by hand.
- Where there is restricted content, a read with references costs up to two more queries for the item, and up
  to two per expanded item that has references of its own. An environment with none pays one query per request
  that expands references, and none otherwise.
- The API's page, post and item write routes take a write key and do not check the role of a named actor (as
  before this spec); the Admin UI's proxy is what keeps Viewers from writing.

## Found by the checks

- The fresh-install proof showed that an author cannot be made with an API key (the author routes are for the
  legacy sign-in); it brings one in with a package. Recorded in the handoff as a gap of its own.
- Documenting `access` in the routes' body schemas made the API accept a single tag written as text
  (`"tags": "members"` becomes `["members"]`, by the server's type coercion). Harmless; noted.
- The full database run caught two stated counts (hook events) that the unit run does not reach.

## Independent review

A separate agent that did not write the code reviewed the change before the commit. Verdict: not ready, for the
first two findings. Everything below was fixed, with tests, before committing, or is listed under "Known limits".

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | High | Saving `access` alone on a published item with a draft waiting published the draft (and made an empty version in a locale the item did not have): through the Admin UI's own button, the MCP tool and the documented request | An access-only save writes the row and returns before any version logic; tested for the three kinds, with a draft and without the body's default locale |
| 2 | High | Page search matched on the stored address of a hidden reference: a read key could spell out a restricted page's slug a character at a time. The sweep did not see it (the marker was not in the response) | Matches are checked again on the fields as the reader gets them, then paged; the test asserts counts and paging for such queries |
| 3 | Medium | A content write hook could change `access` | Protected, like status |
| 4 | Medium | A failing or mis-answering transform on `content:access:before_read` left the visitor all their tags; the docs suggested per-item rules the hook cannot keep | Never fails open (`strict`); docs and spec say what the hook can and cannot decide |
| 5 | Medium | Starter: when the API refused the site's token (secret replaced), a signed-in visitor got 404 on every page | The API is asked once; on refusal the visitor gets the public site and the server logs why |
| 6 | Low | `fields.<key>` filters and sorts ran on stored reference values (an equality oracle) | They run on cleaned fields |
| 7 | Low | The API's feed cache was never cleared: a post just restricted stayed in a cached feed for five minutes | Cleared when a post changes; the downstream `max-age` is documented |
| 8 | Low | A restricted product was not `noindex` on the product route | It is |
| 9 | Low | Up to two extra queries per expanded reference for every environment | One query asks whether anything is restricted; if not, nothing more |
| 10 | Low | Replace-mode import of a package without access would have made restricted items public | Their access is kept, with a warning; tested |
| 11 | Low | Three other spellings of a valid signature verified (spare bits of the last character) | One spelling |
| 12 | Low | The Admin proxy dropped `no-store` from the answer that holds the secret; an unused `readOnly` prop | Passed on; removed |
| 13 | Low | Starter: no limit on passphrase guesses, a 500 on a malformed escape, any cookie of the name forces a per-request render | Said plainly in the code and README (it is a demo sign-in); safe decoding |
| 14 | Low | Docs gaps: tags visible to members, older redirects, the sealing key | Documented |
