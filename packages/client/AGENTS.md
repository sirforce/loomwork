# AGENTS.md: @loomwork-cms/client

The TypeScript client for the Loomwork delivery API (MIT, no runtime dependencies; Node 18+, browsers, edge).

- `src/client.ts`: `createClient({ baseUrl, token, locale?, preview?, fetch?, requestInit? })` and `LoomworkError`.
- `src/types.ts`: response types (`Page`, `Post`, `CollectionItem`, `SeoBlock`, `PublicForm`, …).
- `src/head.ts`: `headTags`, `renderHeadTags`, `safeJsonLd` for the `<head>` of an item's `seo` block.

## Commands

```bash
pnpm --filter @loomwork-cms/client test && pnpm --filter @loomwork-cms/client typecheck && pnpm --filter @loomwork-cms/client build
```

## Compatibility rules

- The public surface is everything exported from `src/index.ts` and the method names in the README table.
  The starters, `@loomwork-cms/mcp` and users' sites depend on it: add, don't rename or remove (that needs a major
  version).
- The key goes in the `Authorization` header, never in URLs. `preview` needs a write key and is server-side only.
- Paths follow the API conventions: `/v2/` prefix and trailing slashes.
- Keep it dependency-free. Admin and write calls belong in their consumers (for example `@loomwork-cms/mcp`), not here.
- TDD with mocked `fetch` (`tests/`). Never name other CMS products.
