---
title: Contributing
description: How to set up Loomwork for development, the checks every pull request must pass, and the project's ground rules for tests, licenses and specs.
updated: 2026-12-16
---

Loomwork's server is AGPL-3.0 and its clients, starters, samples and deployment templates are MIT ([LICENSING.md](https://github.com/sirforce/loomwork/blob/main/LICENSING.md)). Contributions are accepted under the license of the folder they change, and you sign the [Contributor License Agreement](https://github.com/sirforce/loomwork/blob/main/CLA.md) with your first pull request. The full guide is [CONTRIBUTING.md](https://github.com/sirforce/loomwork/blob/main/CONTRIBUTING.md); this page summarizes it.

## Ground rules

- **Tests first.** Every change starts with a failing test. Database behaviour belongs in `api/tests/db/*.db.test.ts`, which run against a real PostgreSQL test database.
- **Permissive open-source dependencies only**: MIT, Apache-2.0, BSD or ISC. `pnpm license:audit` must pass; exceptions need a written reason in `scripts/license-exceptions.json`.
- **Specs for features.** Larger features start as a spec in `specs/`. Implemented specs move to `specs/implemented/`.
- **Changelog.** Add your change under `[Unreleased]` in `CHANGELOG.md`.
- **Conventional commits**: `feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`.

## Set up

```bash
pnpm install
docker compose -f docker/docker-compose.core.yml up -d   # Postgres x2, Valkey, Azurite
cp api/.env.example api/.env
cp admin/.env.example admin/.env.local                    # set the secrets it lists
pnpm --filter api exec prisma migrate deploy
pnpm --filter admin exec prisma migrate deploy --config prisma/prisma.config.ts
pnpm dev                                                  # API on :3800, Admin UI on :3801
```

## Checks before a pull request

```bash
pnpm --filter api exec tsc --noEmit -p .
pnpm --filter admin exec tsc --noEmit -p .
pnpm --filter api exec vitest run
pnpm --filter api test:db          # needs the Postgres container; uses the cms_test database only
pnpm --filter admin exec vitest run
pnpm test:scripts
pnpm license:audit
```

## Style

- TypeScript strict mode; no `any`, no `@ts-ignore`.
- Admin UI: shadcn/ui components and theme tokens so light and dark modes both work. The brand palette and type are in `brand/README.md`.
- Inputs use the right types (`email`, `tel`, `url`, numeric) and every touch target is at least 44px.

## The website and this guide

This site lives in `website/` (Astro). Run it with `pnpm website:dev` and build it with `pnpm website:build`. Docs pages are Markdown files in `website/src/content/docs/`, and every page has an "Edit this page" link.

## Bugs, ideas and security

Use the issue templates on [GitHub](https://github.com/sirforce/loomwork/issues). For security problems, don't open an issue: see [Security hardening](/docs/security/).
