---
paths:
  - "api/src/modules/{visitor-access,pages,posts,collections,content,feeds,docs}/**"
  - "packages/client/src/visitor.ts"
  - "packages/dotnet/**"
  - "starters/nextjs/src/**"
  - "admin/src/components/content/access-card.tsx"
---

# Members-only content (spec 073)

A page, post or collection item can be restricted to site visitors who hold an access tag (`accessMode`,
`accessTags` on the item; `access: { mode, tags }` in the API). A site signs a short-lived token for each visitor
(`X-Loomwork-Visitor-Claims`, HS256, the environment's signing secret) and sends it beside its key.

- **One place builds the condition:** `api/src/modules/visitor-access/access.ts` (`visibleTo`, `restrictTo`,
  `visibleRelated`, `visibleSql`, `mayRead`, `PUBLIC_ONLY`, `countableBy`). The visitor's tags come from the
  request (`request.visitor`, set by `applyVisitorClaims` in the key check); outside a request there are none, so
  a query that uses the helpers and forgets nothing else shows public items only. `preview` (a write key with
  `preview=1`) sees everything.
- **Every delivery read of pages, posts or collection items must use it**, in the query (so counts agree), and
  must pass fields through `hideRestrictedReferences` (`content/hide-references.ts`) before returning them:
  references to restricted items are taken out, expanded or not.
  `api/tests/db/visitor-access-leaks.db.test.ts` asks every `GET` route a read key may call and fails on a route
  it has no request for. **Add your route to its `REQUESTS` when you add one.**
- Feeds, sitemaps, `llms.txt` and share cards use `PUBLIC_ONLY`: never a restricted item, whoever asks.
- Claims that are sent must be good: a bad token is `401 VISITOR_CLAIMS_INVALID`, never ignored. The algorithm
  is fixed in `claims.ts`; do not add a JWT library or a second algorithm.
- A response to a request with claims is `private, no-store` (`visitor-access/plugin.ts`). Nothing that depends
  on a visitor may enter an in-process cache keyed by environment (the feed cache holds public output only).
- The secret is sealed in `Organization.visitorAccess` (`secrets.ts`), shown once, rotated with a grace period,
  never exported. Routes: `/v2/admin/visitor-access/` (Admin).
- **A save of `access` alone must not reach the version logic** (`accessOnly()`; the update services would
  publish a waiting draft). Search, `fields.*` filters and sorts work on fields after `hideRestrictedReferences`,
  never on stored values. A content hook cannot change `access` (`PROTECTED` in `content/hooks.ts`).
- Access is in force when saved, for every locale; it is not versioned and not part of a draft. The Admin UI
  saves it with its own button (`components/content/access-card.tsx`). A restricted item that is renamed gets no
  automatic redirect.
- Hook `content:access:before_read`: once per request with claims; it can only take tags away, and never fails
  open (`strict` in the hook runner: a broken transform refuses).
- Clients: `signVisitorClaims` and `withVisitor` (`packages/client/src/visitor.ts`), `VisitorClaims.Sign` and
  `WithVisitor` (.NET). A client with claims fetches with `cache: 'no-store'`. The Next.js starter's example is
  `src/lib/members.ts`, `members-content.ts`, `/members` and the rewrite in `src/proxy.ts`.
- Media stays public. Docs: `website/src/content/docs/members-only-content.md`.
