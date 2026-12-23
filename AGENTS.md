# AGENTS.md: Loomwork

Instructions for AI coding agents contributing to Loomwork, an open-source, self-hosted, multi-tenant headless
CMS. `CLAUDE.md` adds conventions, `.claude/rules/` has the notes on each feature (read the ones for the code you
change), and `specs/implemented/` has the design decisions.

## Layout

| Path | What | License |
|---|---|---|
| `api/` | CMS API: Fastify 5, Prisma (PostgreSQL), BullMQ on Valkey. Routes in `src/modules/**/**.routes.ts` | AGPL-3.0 |
| `admin/` | Admin UI: Next.js App Router, BetterAuth, shadcn/ui | AGPL-3.0 |
| `packages/client`, `packages/dotnet` | TypeScript and .NET delivery clients | MIT |
| `packages/forms` | Form engine shared by API, Admin UI and sites | MIT |
| `packages/mcp` | MCP server for AI agents (stdio, and `/mcp` in the API) | MIT |
| `packages/cli`, `packages/create-loomwork-site` | `loomwork codegen` (types from the content model) and the site generator | MIT |
| `starters/` | Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core site starters (each has its own AGENTS.md) | MIT |
| `samples/`, `deploy/` | Sample content packs, deployment templates | MIT |
| `website/` | loomwork.link and the developer guide (Astro, Markdown docs) | AGPL-3.0 |
| `specs/` | Specifications; implemented ones move to `specs/implemented/` | |

Licensing details: `LICENSING.md`. MIT folders must never import AGPL code.

## Commands

```bash
pnpm install
docker compose up                                     # the whole product
docker compose -f docker/docker-compose.yml up -d     # services only, then: pnpm dev
pnpm --filter api exec vitest run && pnpm --filter api exec tsc --noEmit -p .
pnpm --filter api test:db                             # real PostgreSQL, databases ending in _test only
pnpm --filter admin exec vitest run && pnpm --filter admin exec tsc --noEmit -p .
pnpm --filter @loomwork-cms/client test                   # likewise forms, mcp
pnpm starters:test && pnpm website:build && pnpm website:test
pnpm test:scripts && pnpm license:audit
```

## Rules

- **TDD.** Write the failing test first, then the code. Every change keeps the commands above green.
- **Test databases.** Database tests only ever touch databases whose names end in `_test`; never
  `cms_content` or `cms_admin`.
- **API conventions.** `/v2/` prefix, trailing slashes, read keys (`cms_read_` + 32 hex) for published content,
  write keys (`cms_write_` + 32 hex) for writes and drafts (`preview=1`). Content is isolated per tenant and
  environment.
- **Dependencies.** Open source with permissive licenses only (MIT, Apache-2.0, BSD, ISC); `pnpm license:audit`
  must pass.
- **Names.** Never name other CMS or form products anywhere (code, docs, samples, tests, commits). Describe
  alternatives by category.
- **Process.** Conventional commits (`feat:`, `fix:`, `docs:`, …). Larger features start as a spec in `specs/`;
  record changes in `CHANGELOG.md` under the spec.
- **Secrets.** Never commit keys or `.env` files; never log tokens. Production refuses known default secrets
  unless `ALLOW_INSECURE_DEFAULT_SECRETS=true` (local compose only). Admin sign-up is `ADMIN_SIGNUP=invite` by
  default. Report vulnerabilities to `info@loomwork.link` (see `SECURITY.md`).
- **Compose ports.** Root and `docker/` compose files bind published ports to `BIND_ADDRESS` (default
  `127.0.0.1`). Do not publish databases on `0.0.0.0` with the development passwords.
