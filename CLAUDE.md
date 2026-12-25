# CLAUDE.md

@AGENTS.md

The import above has the layout, commands and rules every coding agent needs. This file adds what is specific to
working here with Claude Code. Details of each feature are in `.claude/rules/` and load with the files they cover;
`specs/implemented/` has the full reasoning.

## What this is

**Loomwork** (loomwork.link): a self-hosted, multi-tenant headless CMS. The server (`api/`, `admin/`, everything by
default) is AGPL-3.0-only with a commercial license; `packages/client`, `packages/dotnet`, `starters/`, `samples/`
and `deploy/` are MIT. Never describe Loomwork as MIT as a whole. See `LICENSING.md`.

A tenant has users with roles (Owner, Admin, Editor, Viewer, which can differ per environment), branding, and
Development, Staging and Production environments. API keys and content belong to one environment.

## How to work

- **TDD**: write the failing test first, then the least code that passes, then refactor.
- Run the tests for what you changed, once. Run the full suite once at the end. For a hard-to-reproduce bug or a
  risky change (migrations, authentication, sync, imports), check as much as you need to.
- Do what was asked. List other work worth doing at the end and leave it alone.
- Think independently: check what other agents and reviewers claim before acting on it.
- Ask before adding a library whose license you are unsure of. Copyleft would reach the MIT packages and block the
  commercial license, and attribution requirements are not acceptable either.

## Git and releases

- Branch and commit freely, with conventional commits. Use a feature branch for significant work.
- Remotes: `origin` is the private working repository (push here), `public` is the published copy, `archive` is
  the repository from before the rename and is never updated.
  The steps of a release, from commit to production, are in `internal/release.md` (private repository only).
- The `public` remote is updated only by `scripts/publish-public.sh "<message>"`. Never push to it directly.
  It publishes what `scripts/public-include.txt` lists and nothing else: a new top-level path is private until it is
  added there or to `scripts/public-private.txt`. `PUBLISH_DRY_RUN=1` shows what a publish would change.
- When a spec is implemented and tested: add its changes to `CHANGELOG.md` under the spec's heading, tick it in the
  "Implemented Specs" list there, and move the file from `specs/` to `specs/implemented/`.

## Rules that cross features

Breaking one of these usually fails far from the change, so check them whenever you add a route or a write path:

- A new API route needs an entry in `AUDIT_ROUTES` (`api/src/shared/audit/route-map.ts`) and a marked
  authentication hook (`guardRoutes()` or `markAuth`). A new Admin route handler that changes something calls
  `recordAudit()`.
- A delivery read of pages, posts or collection items uses `visibleTo` and `hideRestrictedReferences`, and is added
  to `REQUESTS` in `api/tests/db/visitor-access-leaks.db.test.ts`. Otherwise it can leak members-only content.
- Content is written through the content services, not Prisma, or it skips hooks and stale-draft checks. Imports,
  restores and sync skip hooks on purpose.
- The Admin UI's only public content page is `/preview/<token>` (`.claude/rules/preview-links.md`): never widen
  the middleware's `previewPath()`, and never put a link's token in a log, a title or another address.
- A new way to change published content emits a content event or calls `requestShareCards(organizationId)`.
- Super admins bypass tenant membership: check roles with `holdsRole()` (`admin/src/lib/permissions.ts`), not with a
  membership query alone.
- Audit entries, webhooks and logs carry names of fields and people, never content values or secrets.

## API conventions beyond AGENTS.md

- Read keys go in `?auth_token=`, write keys in `Authorization: Bearer`.
- Content writes answer `202 Accepted` and finish in the background.
- Lists return `meta.count`, `meta.previous_page`, `meta.next_page`. `levels` (1-5) sets how deep references expand.
- Pages have flexible schemas, components and references. Collections have simpler schemas, numeric ids and no
  components. Posts have a fixed schema.

## Admin UI conventions

- Input types: `email`, `tel`, `url`, and `inputMode="numeric"` for numbers, so phones show the right keyboard.
- Interactive elements are at least 44px high. Breakpoints: mobile below 640px, tablet 768px, desktop from 1024px.
- Passwords: at least 12 characters, no complexity rules.

Field length limits (code comments refer to this table):

| Field | Recommended | Max |
|---|---|---|
| Title | 100 | 255 |
| Slug | 100 | 255 |
| Short description | 200 | 500 |
| Rich text | 50,000 | 100,000 |

## Local development

- Local ports: API 3800, Admin UI 3801, content DB 5480, admin DB 5481, Valkey 6380, Azurite 10000. All come from
  environment variables; run a second stack with other ports and `docker compose -p <name>`.
- `NEXT_PUBLIC_APP_URL` is compiled into the Admin UI image: after changing its port, run `docker compose up --build`.
- First-run credentials: `docker compose logs bootstrap`. Create a super admin with `pnpm --filter admin admin:create`.
  Users must be created through BetterAuth (passwords are in `Account`), never by inserting rows.
- `pnpm --filter api test:db` needs the development Postgres and Valkey from `docker/docker-compose.yml`.
- All Admin routes return 404 and the log shows `EMFILE`: start with `WATCHPACK_POLLING=true`. If it persists, stop
  the dev server and delete `admin/.next`.

## Not built yet

The Admin UI has no screens for approval pipelines or bulk operations; their API routes work.
(Content version history, scheduling and preview links have theirs since spec 083: the History tab, the Schedule
card and the Preview links card of the page, post and item editors, Content → Scheduled, and the public preview
page at `/preview/<token>`. Recurring schedules and "embargo" exist in the API only, with known faults:
`.claude/rules/content-scheduling.md`. There is no environment-wide list of preview links.) There is no breached-password check.
