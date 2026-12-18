# Contributing to Loomwork

Thanks for helping. Loomwork's server is licensed under the AGPL-3.0; the clients, starters, samples and deployment
templates are MIT ([LICENSING.md](LICENSING.md)). Contributions are accepted under the license of the folder they
change.

**Contributor License Agreement.** Loomwork is also offered under a commercial license ([COMMERCIAL.md](COMMERCIAL.md)),
so every contributor signs the [CLA](CLA.md): add the sign-off line it gives to your first pull request. The **CLA** check on every pull request
confirms it. You keep
your copyright, and your contribution always stays available under its open-source license.

## Ground rules

- **Tests first.** Every change starts with a failing test (see `CLAUDE.md`, "Test-Driven Development").
  Database behaviour belongs in `api/tests/db/*.db.test.ts`, which run against a real PostgreSQL test database.
- **Open source dependencies only**, under permissive licenses (MIT, Apache-2.0, BSD, ISC). `pnpm license:audit`
  must pass; exceptions need a written reason in `scripts/license-exceptions.json`.
- **Specs for features.** Larger features start as a spec in `specs/`. Implemented specs move to `specs/implemented/`.
- **Changelog.** Add your change under `[Unreleased]` in `CHANGELOG.md` ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/)).
- **Conventional commits:** `feat:`, `fix:`, `test:`, `docs:`, `refactor:`, `chore:`.

## Local setup

- **Everything in Docker:** `docker compose up` (see the README quick start).
- **Apps on your machine, services in Docker:** follow "Local development without Docker for the apps" in the
  [README](README.md). It covers the env files, the shared `PROVISIONING_SECRET` and both database migrations.
- **A stack with sample content** (for starters and demos): `pnpm demo [sample-set]`.

## Checks before opening a pull request

```bash
pnpm --filter api exec tsc --noEmit -p .
pnpm --filter admin exec tsc --noEmit -p .
pnpm --filter api exec vitest run
pnpm --filter api test:db          # needs the Postgres container; uses the cms_test database only
pnpm --filter admin exec vitest run
pnpm test:scripts
pnpm license:audit
```

CI runs the same checks on every pull request.

## Style

- TypeScript strict mode; no `any`, no `@ts-ignore`.
- Admin UI: shadcn/ui components and theme tokens (`bg-card`, `text-muted-foreground`, …) so light and dark
  modes both work; see `brand/README.md` for the Loomwork palette and type.
- Input types and touch targets follow the UI guidelines in `CLAUDE.md`.

## Reporting bugs and requesting features

Use the issue templates. For security problems, don't open a public issue: email
[info@loomwork.link](mailto:info@loomwork.link) with a subject that starts with `[security]`, or use GitHub
private vulnerability reporting once it is enabled. See [SECURITY.md](SECURITY.md).
