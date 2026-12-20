# CLAUDE.md

> Cross-tool agent instructions (short version) are in [AGENTS.md](AGENTS.md); this file has the full detail.

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Loomwork** (loomwork.link): an open-source headless CMS. Server (`api/`, `admin/`, everything by default) is
AGPL-3.0-only; `packages/client`, `packages/dotnet`, `starters/`, `samples/` and `deploy/` are MIT (own `LICENSE`
files). Dual-licensed: commercial license in `COMMERCIAL.md`, contributors sign `CLA.md`. See `LICENSING.md`. Two applications:

1. **CMS API** (`api/`): RESTful content API with stable conventions for pages, posts and collections, usable from any HTTP client
2. **Admin UI** (`admin/`): Next.js web interface for managing tenants, users, and content

**Goal**: Self-hosted, open-source headless CMS with multi-tenant support.

## Development Principles

### Test-Driven Development (TDD)
All implementation MUST follow TDD:
1. Write failing test first
2. Write minimal code to pass
3. Refactor
4. Repeat

Tests should cover:
- Unit tests for services/utilities
- Integration tests for API endpoints
- Component tests for UI

### Git Practices
- No remote origin configured
- Free to create branches and commit
- Use conventional commits: `feat:`, `fix:`, `test:`, `docs:`, `refactor:`
- Create feature branches for significant work

### Changelog
- **IMPORTANT**: Update `CHANGELOG.md` after completing each spec implementation
- Follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format
- Group changes under the spec number and name
- Include: Added, Changed, Deprecated, Removed, Fixed, Security sections as needed

### Spec Implementation Tracking
When a spec is fully implemented and tested:
1. Update `CHANGELOG.md` with all changes under the spec heading
2. Move the spec file from `specs/` to `specs/implemented/`
3. Update the "Implemented Specs" checklist in `CHANGELOG.md`

**Folder Structure:**
- `specs/` - Pending specifications
- `specs/implemented/` - Completed specifications

### Open Source Libraries Only
All third-party libraries must be:
- Open source
- Free to use without attribution requirements
- If uncertain about a library, ASK before using

## Technology Stack

### CMS API
- **Runtime**: Node.js 20+ / TypeScript 5.x
- **Framework**: Fastify 4.x
- **Database**: PostgreSQL 15+ (Prisma ORM)
- **Job Queue**: BullMQ (Valkey, Redis protocol)
- **Media**: pluggable storage (Azure Blob / Azurite locally, S3-compatible); see spec 041
- **Auth**: API tokens (read/write per environment)
- **Testing**: Vitest + Supertest

### Admin UI
- **Framework**: Next.js 16 (App Router)
- **UI**: shadcn/ui + Tailwind CSS
- **Auth**: BetterAuth (Google OAuth + credentials)
- **Email**: Resend
- **Testing**: Vitest + React Testing Library + Playwright

## Multi-Tenant Architecture

```
Super Admin (system-wide)
└── Tenant (client org)
    ├── Users with roles (Owner/Admin/Editor/Viewer)
    ├── Branding (logo, colors)
    ├── Environment: Development 🟢 → API Keys → Content
    ├── Environment: Staging 🟡 → API Keys → Content
    └── Environment: Production 🔴 → API Keys → Content
```

- Users can have different roles per environment
- API keys are scoped to environments
- Content is isolated by tenant + environment
- Tenant branding customizes Admin UI appearance

## Project Structure

```
cms/
├── api/                    # CMS API (Fastify)
│   ├── src/
│   │   ├── modules/       # pages, posts, collections, media, etc.
│   │   ├── shared/        # middleware, utils, types
│   │   └── jobs/          # background workers
│   ├── prisma/            # Content database schema
│   └── tests/             # API tests
├── admin/                  # Admin UI (Next.js)
│   ├── src/
│   │   ├── app/           # App Router pages
│   │   ├── components/    # UI components
│   │   └── lib/           # auth, api client, utils
│   ├── prisma/            # Admin database schema
│   └── tests/             # UI tests
├── docs/                  # Project docs (API reference: served by the API at /docs)
├── specs/                 # Implementation specifications
├── docker/                # Docker configurations
└── scripts/               # Utility scripts
```

## Port Configuration

Ports are configured via environment variables to avoid conflicts:

```bash
# CMS API
API_PORT=3800           # Default: 3000
API_HOST=0.0.0.0

# Admin UI
ADMIN_PORT=3801         # Default: 3001

# PostgreSQL (Content DB)
CONTENT_DB_PORT=5480    # Default: 5432

# PostgreSQL (Admin DB)
ADMIN_DB_PORT=5481      # Default: 5433

# Valkey (Redis protocol; service name `redis`)
REDIS_PORT=6380         # Default: 6379

# Azurite (Azure Blob emulator for media)
AZURITE_BLOB_PORT=10000
```

### Running on Custom Ports

```bash
# Quick start on specific ports
API_PORT=3800 pnpm --filter api dev
ADMIN_PORT=3801 pnpm --filter admin dev

# Or use .env.local files
echo "API_PORT=3800" >> api/.env.local

# Docker with custom ports (root compose file publishes every port from env)
API_PORT=3900 ADMIN_PORT=3901 CONTENT_DB_PORT=5580 ADMIN_DB_PORT=5581 \
  REDIS_PORT=6480 AZURITE_BLOB_PORT=10100 docker compose -p loomwork-alt up
```

### ngrok Preview Setup

Run a preview instance alongside local development:

```bash
# Terminal 1: Local dev
API_PORT=3800 pnpm --filter api dev

# Terminal 2: Preview instance for ngrok
API_PORT=3850 CONTENT_DB_PORT=5490 docker compose -f docker/docker-compose.preview.yml up
ngrok http 3850
```

## Docker Configuration

Two ways to use Docker:

| File | What it runs | Use for |
|------|--------------|---------|
| `docker-compose.yml` (root) | Postgres x2, Valkey, Azurite, migrations, API, worker, Admin UI, first-run bootstrap | `docker compose up`: the whole product, no cloud accounts |
| `docker/docker-compose.yml` | Postgres x2, Valkey, Azurite only (containers named `cms-*`) | Infra for local development with `pnpm dev` |

Root compose details:
- Images: `api/Dockerfile` (targets `runtime` for API + worker, `migrate`) and `admin/Dockerfile` (targets `runtime`, `tools` for migrations + bootstrap). Build context is the repo root; `.dockerignore` keeps it small.
- Startup order: databases healthy → `migrate-content` / `migrate-admin` → `api` healthy → `worker`, `admin`, `bootstrap`.
- `bootstrap` (`admin/scripts/bootstrap.ts`, logic in `admin/src/lib/bootstrap.ts`) is idempotent: creates the super admin (generated password printed once, or `LOOMWORK_ADMIN_PASSWORD`) and, on a fresh install, the "Demo" tenant with provisioned Development/Staging/Production environments. See the output again with `docker compose logs bootstrap`.
- Media goes to Azurite: `AZURE_STORAGE_CONNECTION_STRING` points at `http://azurite:10000`, `AZURE_STORAGE_PUBLIC_URL` at the published host port so browsers can load files.
- `NEXT_PUBLIC_APP_URL` is compiled into the Admin UI image; it follows `ADMIN_PORT` (or `ADMIN_PUBLIC_URL`). Change the port → rebuild (`docker compose up --build`).
- Secrets (`BETTER_AUTH_SECRET`, `PROVISIONING_SECRET`, `KEY_ENCRYPTION_SECRET`, `JWT_SECRET`, `COMMERCE_SECRET_KEY`)
  have insecure local defaults. The compose file sets `ALLOW_INSECURE_DEFAULT_SECRETS=true` so the API and Admin UI
  will start with them in production mode (they log a warning). Published ports bind to `BIND_ADDRESS` (default
  `127.0.0.1`). For anything others can reach, set real secrets, set `ALLOW_INSECURE_DEFAULT_SECRETS=false`, and only
  then consider opening `BIND_ADDRESS`. Prefer a template under `deploy/` for real deployments.
- No fixed `container_name`s, so `-p <project>` runs isolated copies side by side.

## Environment Configuration

### Required Environment Variables

Create `.env.local` files from examples:

```bash
cp api/.env.example api/.env.local
cp admin/.env.example admin/.env.local
```

### Credential TODOs

The following credentials need to be configured (see `.env.example` files):

- [ ] **Media storage** (production): Azure Blob (`AZURE_STORAGE_CONNECTION_STRING`) or S3-compatible (`S3_*`); locally Azurite needs nothing (spec 041)
- [ ] **Provisioning and key encryption**: `PROVISIONING_SECRET` (API + Admin, same value), `KEY_ENCRYPTION_SECRET` (Admin) (spec 049)
- [ ] **Google OAuth**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
- [ ] **Resend**: `RESEND_API_KEY` and `EMAIL_FROM` (Admin: password reset, email verification, invitations; sender
  domain verified in Resend; without them production logs a warning and sends nothing). API: `RESEND_API_KEY`, `FORMS_FROM`
- [ ] **BetterAuth**: `BETTER_AUTH_SECRET` (generate with `openssl rand -base64 32`)

## Theming

### User Preferences
- Light / Dark / System mode
- Persisted per user in database

### Tenant Branding
- Logo URL
- Primary color
- Accent color
- Applied to Admin UI when viewing tenant content

## Audit Logging

Every operation that changes something, and every security-relevant event, is recorded once (spec 056). There are two
stores; the Admin UI shows them as one timeline per tenant (**Settings → Audit Log**), each row marked Admin or API.

### What's Logged
- **Who**: user (id + email), API key (id + prefix), `system` (jobs) or `mcp`
- **What**: action (e.g. `content.page.updated`, `people.member.removed`, `auth.sign_in.failed`) and outcome
  (`success`, `failure`, `denied`)
- **Where**: tenant/environment (Admin) or organization (API), resource type, id and name
- **When**: timestamp (UTC)
- **Context**: IP address, user agent, request id; for API events also method, path (no query string) and status
- **Detail** (`metadata`): changed field names, version numbers, counts. Never values.

### What's NOT Logged
- Content bodies or field values (only field names)
- Passwords, tokens, API keys, `Authorization` headers, query strings (`auth_token`); both stores sanitize metadata
  on write and drop secret-looking keys and values

### API (content DB, `AuditEvent`)
- `api/src/shared/audit/`: an `onResponse` hook records every non-GET request under `/v2/` and `/preview/`, export
  GETs, and every 401/403/429 (`access.denied`, `access.rate_limited`). Writes go through a buffered batch writer
  and never block or fail a request.
- Action map: `api/src/shared/audit/route-map.ts` (`AUDIT_ROUTES`). A test fails when a mutating route has no entry;
  unmapped routes still get `api.<method>` with the route pattern. **Add an entry when you add a route.**
- `X-Loomwork-Actor` (an email, or `mcp`) names who is acting. In production a person is believed only when the
  name is signed with `PROVISIONING_SECRET` (`X-Loomwork-Actor-Signature`; the Admin UI's `actorHeaders()` adds it,
  `api/src/shared/audit/actor-signature.ts` checks it) or the request used the provisioning secret itself. A write
  key that only names someone is recorded as the key. Read keys' headers are ignored.
- Background work records `system` events via `recordAuditEvent()`: scheduled publishing, failed webhook deliveries
  (last attempt), form notifications, imports/restores (counts), pruning.
- Read: `GET /v2/admin/audit/` (write key; filters `action` prefix, `actor`, `actor_type`, `resource_type`,
  `resource_id`, `outcome`, `from`, `to`, `q`; cursor pagination) and `GET /v2/admin/audit/export.csv`.

### Admin (admin DB, `AuditLog`)
- `recordAudit()` from `@/lib/audit` in every POST/PUT/PATCH/DELETE route handler; `tests/unit/audit/route-coverage.test.ts`
  scans `src/app/api/**/route.ts` and fails on a handler without one. **Call it when you add a route.**
- BetterAuth hooks (`src/lib/auth.ts`, mapping in `src/lib/audit/auth-events.ts`): sign-in success/failure, sign-up,
  sign-out, password change/reset, email verification, OAuth link/unlink, session revocation.
- Exports of the audit log are themselves recorded (`audit.exported`).

### Retention
- Per tenant (`Tenant.auditRetention`): `30d`, `60d`, `90d`, `180d`, `365d`, `730d` (2 years) or `forever`.
  **Default `forever`**: nothing is pruned until someone chooses a period.
- Only owners and super admins can change it; shortening asks for the tenant name and shows how many entries the
  next run deletes. The setting is pushed to each environment's API organization (`Organization.auditRetention`)
  through `PUT /v2/internal/organizations/:externalId/audit-retention`.
- Jobs: the API worker's daily BullMQ `audit-prune` job (03:30 UTC) and `pnpm --filter admin audit:prune` (run daily
  by a scheduled job; see `deploy/`). Each run records one `audit.pruned` event per tenant/organization with the
  count and cutoff; that record is itself subject to retention.
- Entries without a tenant/organization (failed sign-ins, super admin actions, denials before a key is known) follow
  `AUDIT_RETENTION_UNSCOPED` (same values; unset = forever) in each app.
- **Pruned entries are deleted permanently and cannot be recovered.** Export first if you need a record.

## Authentication & User Management

### Password Requirements (Modern Practices)
- Minimum 12 characters
- Planned, not implemented: check against a breached password database (HaveIBeenPwned API)
- Two-factor sign-in, sign-in links and a sign-in captcha: spec 069 (see its section below)
- No arbitrary complexity rules
- Hashed by BetterAuth (its built-in password hasher); not a separate bcrypt cost-12 path in this repo

### Auth Flows to Implement
- [x] Spec: Email/password registration (invitation-only by default: `ADMIN_SIGNUP=invite`; set `open` to allow public sign-up)
- [x] Spec: Google OAuth
- [x] Spec: Email invitation flow
- [x] Spec: Password change (authenticated)
- [x] Spec: Forgot password (email reset link; sent through Resend when configured, otherwise nothing is sent and production does not log the link)
- [x] Spec: Email verification (required for new sign-ups when email sending is configured)

### Session Management
- BetterAuth database sessions (not JWT refresh tokens for the Admin UI)
- Session stored server-side
- Configurable expiry (default: 7 days)

## Implementation Specs

All planning documents are in `specs/`. Start with `000-implementation-overview.md`.

**Total: 35 specifications**

### CMS API (001-018)
- 001-012: Core API (pages, posts, collections, media, webhooks, feeds, jobs, localization)
- 013-018: Advanced features (version history, scheduling, workflow, preview URLs, bulk ops, monitoring)

### Admin UI (019-032)
- 019-024: Foundation (architecture, multi-tenant schema, auth, users, tenants)
- 025-029: Features (content UI, API keys, audit logging, dev environment, theming)
- 030-032: Advanced (deep linking, super admin reporting, backup/restore)

### Cross-Cutting (033-037)
- 033: API documentation (OpenAPI 3.1 + Scalar viewer)
- 034: API key rotation (primary/secondary keys, platform admin override)
- 035: Security & access control (token-level permissions)
- 036: Admin UI guidelines (input types, Tiptap editor, responsive design)
- 037: Integration testing (JavaScript API client validation, configurable data seeding)

### Implementation Order
1. **Phase 1**: 001-003 (API foundation)
2. **Phase 2**: 004-006, 011 (content APIs + job processing)
3. **Phase 3**: 007-009, 012, 018 (supporting features + monitoring)
4. **Phase 3.5**: 013-017 (content workflow features)
5. **Phase 4**: 028, 019-022 (Admin UI foundation)
6. **Phase 5**: 023-027, 029 (Admin UI features)
7. **Phase 6**: 033-037 (cross-cutting quality)

### Recommended Starting Point
Begin with **028-development-environment** to set up the monorepo structure, then **001-project-setup-architecture** for the API foundation.

## Commands

### Development

```bash
# Install all dependencies
pnpm install

# Whole product in Docker (no local Node needed)
docker compose up                 # http://localhost:3801, credentials in the bootstrap logs

# Local development (hot reload)
docker compose -f docker/docker-compose.yml up -d   # Postgres, Valkey, Azurite
pnpm dev                          # API + Admin (parallel)

# Or start individually
pnpm --filter api dev             # Just API
pnpm --filter admin dev           # Just Admin UI
pnpm --filter api dev:worker      # Just workers

# With custom ports
API_PORT=3800 ADMIN_PORT=3801 pnpm dev
```

### Testing

```bash
pnpm test                         # All tests
pnpm --filter api test            # API tests
pnpm --filter admin test          # Admin UI tests
pnpm test:coverage                # With coverage
```

### Database

```bash
pnpm --filter api prisma migrate dev      # Content DB migrations
pnpm --filter admin prisma migrate dev    # Admin DB migrations
pnpm --filter api prisma db seed          # Seed content
pnpm --filter admin db:seed               # Seed admin (creates super admin)
```

### Bootstrap

```bash
pnpm --filter admin bootstrap     # Idempotent: super admin + provisioned Demo tenant
pnpm --filter admin admin:create  # Interactive super admin creation
```

## Key API Patterns

When implementing the CMS API:

1. **URL Structure**: `/v2/` prefix, trailing slashes required
2. **Auth**: `?auth_token=xxx` for read, `Authorization: Bearer xxx` for write
3. **Async Writes**: Return `202 Accepted`, process in background
4. **Pagination**: `meta.count`, `meta.previous_page`, `meta.next_page`
5. **References**: `levels` parameter (1-5) controls expansion depth
6. **Preview**: `preview=1` returns draft content

## Content Types

1. **Pages**: Flexible schemas, components, repeaters, references
2. **Collections**: Simpler schemas, numeric IDs, no components
3. **Blog Posts**: Fixed schema with categories, tags, authors

## Key Design Decisions

These decisions were made during specification planning:

### Content Workflow
- **Model**: Multi-stage approval pipeline (e.g., Draft → Editorial → Legal → Final)
- **Assignments**: Content assigned to specific users/roles at each stage
- **Notifications**: Email on stage entry and when changes requested

### Content Scheduling
- **Types**: One-time publish/unpublish, recurring windows, embargoes
- **Time zones**: Full IANA timezone support
- **Recurring**: Supports weekday/weekend, seasonal, business hours patterns

### Version History
- **Retention**: Configurable per tenant (count-based or time-based)
- **Preserved**: Always keep published versions and first version (configurable)
- **Cleanup**: Automated daily job

### Preview URLs
- **Access types**: Public, login-required, or email allowlist
- **Gating**: Email verification with 6-digit codes for allowlist
- **Feedback**: Reviewers can approve/reject from preview page

### API Keys
- **Primary/Secondary**: Support key rotation without downtime
- **Secondary expiry**: Time-limited, auto-expires if not promoted
- **Platform admin**: Can set explicit key values for any environment (migration support)

### Rich Text Editor
- **Component**: Tiptap (ProseMirror-based)
- **Features**: Configurable toolbar, HTML source editing, character counts

### API Documentation
- **Format**: OpenAPI 3.1
- **Viewer**: Scalar (modern alternative to Swagger UI)

### Integration Testing
- **Client**: Uses a real JavaScript API client for validation
- **Data volume**: Configurable via CLI (minimal/moderate/stress/custom)

## Validation & UX Guidelines

### Input Types (Admin UI)
- Email fields → `type="email"` (email keyboard on mobile)
- Phone fields → `type="tel"` (phone keyboard)
- URLs → `type="url"` (URL keyboard)
- Numbers → `inputMode="numeric"` (number pad)

### Touch Targets
- Minimum 44px height for all interactive elements

### Responsive Breakpoints
- Mobile: < 640px
- Tablet: 768px
- Desktop: 1024px+

### Field Length Limits
| Field Type | Recommended | Max |
|------------|-------------|-----|
| Title | 100 | 255 |
| Slug | 100 | 255 |
| Short description | 200 | 500 |
| Rich text | 50,000 | 100,000 |

## Troubleshooting

### macOS EMFILE Errors (Too Many Open Files)

Next.js dev server may fail with `EMFILE: too many open files` errors, causing all routes to return 404.

**Symptoms:**
- All routes return 404
- Server logs show repeated `Watchpack Error (watcher): Error: EMFILE`
- `.next/app-build-manifest.json` only shows `/layout` and `/_not-found`

**Fix (Recommended):**
```bash
# Use WATCHPACK_POLLING to avoid native file watchers
cd admin
WATCHPACK_POLLING=true DATABASE_URL="postgresql://cms:cms_dev_password@localhost:5481/cms_admin" PORT=3801 pnpm dev
```

**Alternative Fix:**
```bash
# Kill the server
pkill -f "next dev"

# Clear the corrupted .next cache
rm -rf admin/.next

# Restart with increased file descriptor limit (may not always work)
cd admin && ulimit -n 10240 && PORT=3801 pnpm dev
```

### Admin User Creation & Authentication

**Creating a Super Admin:**
```bash
# Option 1: Use the interactive script
cd admin && pnpm admin:create

# Option 2: Create via API then promote
curl -X POST "http://localhost:3801/api/auth/sign-up/email" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123456","name":"Admin"}'

# Then promote to super admin via database
docker exec cms-postgres-admin psql -U cms -d cms_admin -c \
  "UPDATE \"User\" SET \"isSuperAdmin\" = true, \"emailVerified\" = true WHERE email = 'admin@example.com';"
```

**Login Issues (Invalid Credentials):**
- BetterAuth stores passwords in the `Account` table, not `User.passwordHash`
- Users must be created via BetterAuth signup API (not direct DB insert)
- If login fails with "Invalid email or password", recreate the user via the signup API

**Database Connection Caching:**
If the server doesn't see database changes, restart with explicit DATABASE_URL:
```bash
pkill -f "next dev"
rm -rf admin/.next
cd admin && DATABASE_URL="postgresql://cms:cms_dev_password@localhost:5481/cms_admin" PORT=3801 pnpm dev
```

### Super Admin API Access

Super admins bypass tenant membership checks. All tenant/environment API endpoints must include this pattern:
```typescript
// Check if user is super admin first
const user = await prisma.user.findUnique({
  where: { id: session.user.id },
  select: { isSuperAdmin: true },
});

// Only check membership if not super admin
if (!user?.isSuperAdmin) {
  const membership = await prisma.tenantMember.findFirst({...});
  if (!membership) return 403;
}
```

## Remediation Fixes (January 2026)

The following gaps were identified and fixed during a comprehensive review:

### Admin UI Features Added

| Feature | Location | Notes |
|---------|----------|-------|
| User Profile page | `/profile` | Edit name, avatar; includes password change and theme settings |
| Password Change UI | `/profile` (Security tab) | Requires current password, min 12 chars |
| Theme Preferences | `/profile` (Appearance tab) | Light/dark/system modes |
| Webhooks Management | `/settings/webhooks` | CRUD for webhooks, event subscriptions, delivery history |
| Media Library | `/content/media` | Grid/list view, upload, search, filter by type |
| Audit Log link | Sidebar | Added to Settings section |

### API Fixes

| Endpoint | Fix Applied |
|----------|-------------|
| `/api/user/profile` | New endpoint for GET/PATCH user profile |
| `/api/tenants/[id]/backups` | Added OWNER role + super admin checks |
| `/api/tenants/[id]/environments/[id]/backups` | Added ADMIN/OWNER role + super admin checks |

### Component Additions

- `RadioGroup` component (`components/ui/radio-group.tsx`) - for theme selector
- Added `@radix-ui/react-radio-group` dependency

### Sidebar Navigation Updates

Added links for:
- Webhooks (Settings section)
- Audit Log (Settings section)
- Media (Content section)

### Still Pending (Future Work)

- Schema management UI (page types, collection schemas); today schemas come from the API and package imports
- Content workflow UI (approval pipelines)
- Content scheduling UI
- Version history UI
- Preview URLs management
- Admin UI screens for workflow, bulk operations and preview links (their API routes work and are authenticated: spec 051)
- The breached-password check (see above)

## Identities and access (spec 051)

- **One `Actor`** for anything that records or checks who did something: `api/src/shared/actor/`
  (`{ type: 'admin_user' | 'api_key' | 'system' | 'visitor', id, email?, role? }`). Store it with `storedActor()`
  (never the role). Don't add foreign keys to the API's `User` table: people live in the Admin database.
- **A person reaches the API only through the Admin UI's proxy**, which signs their email, user id, effective role
  in that environment and the environment id (`identityHeaders()` in `admin/src/lib/actor-headers.ts`;
  `namedIdentity()` in `api/src/shared/audit/actor-signature.ts`). `requireActor()` refuses (403) a request that
  names a person it cannot verify; a write key with no person is an `api_key` actor with Admin rights in its
  environment. Use `actorWith(request, 'EDITOR', …)` for a minimum role.
- **Route inventory**: `api/tests/db/route-inventory.db.test.ts` fails when a route has no marked authentication
  hook (`markAuth`) and is not in `api/src/shared/http/public-routes.ts` with a reason. Guard a whole plugin with
  `guardRoutes()`, not `addHook('preHandler', …)`, so the inventory sees it.
- **Authorization matrix**: `createAccessFixture()` (`api/tests/db/access-fixture.ts`) and
  `admin/tests/fixtures/access.ts` hold tenants A and B, three environments, keys and eight people. New routes get
  a table-driven test like `api/tests/db/access-051.db.test.ts` and `admin/tests/unit/api/cms-proxy-051.test.ts`.
- Content named by id is found with `requireContent(organizationId, …)` and changed through
  `api/src/modules/content/by-id.ts`, which uses the same services and events as the single-item routes.
- Does a person hold a role? `holdsRole(userId, tenantId, environmentId, role)` in `admin/src/lib/permissions.ts`.

## Copy and sync between environments (spec 078)

`api/src/modules/sync/` (API), `admin/src/lib/environment-sync.ts` + `admin/src/app/api/sync/route.ts` (Admin UI),
Settings → Copy and sync, and "Copy to…" in the editors. Public description: `website/src/content/docs/copy-and-sync.md`.

- **Each environment answers for itself, with its own key.** Source: `manifest`, `package`, `record`. Target:
  `compare`, `run`. Nothing in the API reads another environment's content. The one exception is a file's bytes
  (`siblingMedia` in the import): only when the database says the file belongs to an environment of the same
  tenant. Do not add a route that takes "the other environment's id" and reads it.
- **Origin keys** (`originKey` on Page, Post, CollectionItem, Media, ContentNote, ContentNoteReply) are the
  identity across environments. Environments share one database, so **an id can never be reused in another
  environment**: anything new that must be "the same thing" in two environments needs an origin key.
- **Checksums** (`manifest.ts`, pure) must be the same for the same content everywhere: file addresses become
  `media:<key>`, references to collection items become `item:<key>`, a product's stock is left out, version
  numbers and dates are not part of it. A new field that belongs to an environment must be left out there too,
  or every thing will show as different. Only names and hashes leave the module, never values.
- **What never moves** is decided in `run()`: `site`, settings, integrations, schedules and notes sections of
  the package are dropped and re-applied from the signed `sync` section under its own rules. Stock is put back
  from the target for every SKU it has. Do not pass a package's `site` to the import from here.
- **A package is signed** (`installationMac`, over the package's checksum and the whole `sync` section) and
  good for 24 hours. `run()` calls `assertFromSource` first. Anything new that travels beside the package goes
  **inside** the `sync` section so that it is signed.
- **Roles are the API's**: Admin for everything; an Editor for exactly one page, post or item, arriving as a
  draft, no schedule, no type added or changed (`assertSingleCopy` in both `buildPackage` and `run`). The
  Admin route only checks Editor-or-above in both environments and the typed name.
- **Content is written by the import**, not the content services: no hooks, no per-item webhooks or audit
  entries, on purpose (decision 7). One audit entry per side, one `requestShareCards`, and one webhook event
  `environment.synced` per run that changed something (counts and kinds, never content).
- **Removals** happen inside the import's transaction (`after`), only for things the comparison of the source's
  whole manifest says are `only_target`, as soft deletes: those named in `remove`, and all of each kind in
  `replace` (`replace_all` = every kind). Forms, types, collections and authors are never removed. A product
  held by a paid, unfulfilled order is removed with a warning (`commerce.removed_with_orders`), not refused.
- `importPackage` options added for this: `adoptOrigin`, `pairs`, `originRefs`, `siblingMedia`, `after`.
  Ordinary imports pass none of them.

## Editing together (spec 076)

- **Stale-draft protection** is `api/src/modules/versions/stale.ts`. Every update site in `PagesService`,
  `PostsService` and `CollectionsService` calls `assertFresh(kind, id, locale, input.base_version, newest)` right
  after it reads the newest version, and takes the next version number **from that same row**
  (`(existing?.versionNumber ?? 0) + 1`, never a second query). The unique index on (item, locale, version
  number) then makes compare-and-write atomic: a racing save collides, `guarded()` runs it again, and it finds
  the newer version and answers `409 STALE_DRAFT`. Keep both halves when you add a writer of versions.
- `base_version` is optional (requiring it would break existing callers). The Admin UI always sends it.
  A hook cannot change it: `update()` puts the caller's value back after `beforeContentWrite`.
- Versions carry `savedBy` (`savedByNow()` from the request's actor). The 409 and the stream hold names of
  fields and people, never field values.
- **Presence** is `api/src/modules/presence/`: `presence.store.ts` (Valkey and in-memory, one contract;
  `PRESENCE_STORE`), `presence.service.ts`, `presence.routes.ts` (the SSE stream hijacks the reply only after
  every refusal has been answered as JSON). Keys are `presence:<organizationId>:<TYPE>:<itemId>`; the item is
  looked up in the caller's organization first, on every route.
- The lock is **soft**: no save is refused for not holding it. Do not turn it into an authorization check.
- In `updateNow` of the three content services the item's own row is changed by `applyRow()`, **after** the
  versions are written (and "supersede the previous version" comes after the insert). A refused save must leave
  nothing behind: do not move a write above the version insert.
- `pnpm --filter api test:db` needs the development Valkey too (`docker/docker-compose.yml`, port 6380): the
  Valkey presence store is tested on its database 15 (`TEST_REDIS_URL` to point elsewhere).
- Heartbeats and leaves are mapped in `AUDIT_ROUTES` with `skip`; only the take-over is recorded.
- Admin UI: `useEditorGuard` (`admin/src/hooks/use-editor-guard.ts`) is what an editor uses: `guard.loaded(version)`
  after a read, `guard.save((base_version) => cmsApi.update…({ …, base_version }))` for every save,
  `enabled: !guard.blocked` on autosave, `<EditorGuards guard={guard} />` and a `<fieldset disabled={guard.readOnly}>`
  around the fields. A handler that shows an error for a failed save must return first when `staleFrom(err)`.
- The content proxy relays `text/event-stream` responses with `relayEventStream` and re-checks membership.

## Versioned documentation (spec 075)

Workspaces → versions → a tree of doc pages. `api/src/modules/docs/`; Admin UI **Content → Docs**
(`admin/src/app/(dashboard)/content/docs/page.tsx`, `admin/src/lib/docs.ts`).

- A **doc page is a `Page`** with `docVersionId`, `docSlug`, `docParentId`, `docOrder` and no page type. Its
  `slug` is generated (`generatedPageSlug`: `doc-<version id tail>-<doc slug>`) and nobody types it. Fields are
  `title`, `body`, `summary`. Everything keyed by page id or page slug (history, schedules, workflow, notes, share
  cards, the page editor) works unchanged.
- **Doc pages are in no ordinary page route**: `PagesService.list` and `search` always filter
  `docVersionId: null`, and `get` does unless it is a preview read (the editor). Keep that filter in any new
  page listing. The page routes refuse to rename one.
- **Exactly one latest per workspace**: `makeLatest` and `updateVersion` take `SELECT … FOR UPDATE` on the
  workspace row inside a transaction, and the partial unique index `DocVersion_one_latest_per_workspace` backs
  it. The latest version cannot be archived, unpublished or deleted.
- **A new version copies** the source's pages directly with Prisma in one transaction (not through the page
  service: the copy must be all or nothing), as drafts, then sends `page` created events.
- `places.ts` (pure): `placePages` builds the tree and paths; a page whose parent is not among the rows is left
  out with everything under it. `doc-places.ts`: `docPlaces(organizationId)` gives every doc page's site address,
  `noindex`, canonical and whether anyone can reach it. `collectEntries` (sitemap, llms.txt, SEO audit) and the
  page editor's read use it. **A page under a restricted or draft page is not `delivered`.**
- Delivery `/v2/docs/…` goes through `visibleTo` and `hideRestrictedReferencesIn`; its routes are in the leak
  sweep (`api/tests/db/visitor-access-leaks.db.test.ts`).
- Roles: `maintains(actor, workspace)` in `docs.service.ts`. Maintainers are emails checked with `membersOf`
  when they are set (503 when the Admin UI cannot be asked).
- Packages: `docs` (workspaces and versions) and `doc` on each page; imported before pages, parents set after.

## Import from a blog export file (spec 074)

An Admin uploads the XML export of a blog (RSS 2.0 with export namespaces), reads a report, then starts a job
that brings in posts, pages, authors, categories, tags, media and redirects. `api/src/modules/blog-import/`.

- **Never name the platform.** UI and docs say "blog export file". The namespace URIs in `parse.ts` (and in the
  fixtures under `api/tests/fixtures/blog-export/`) are the format's own and are the only place it appears.
- `parse.ts`: streaming (`saxes`), **no DTD**: a `<!DOCTYPE>` ends the read, so no entity expansion and no
  external entities. Do not swap in a parser that reads DTDs, and do not add entities.
- `guard.ts` sees every piece of the file **before** the parser: it bounds one tag (attributes included),
  comments, runs of text and depth. The parser builds a whole tag before it reports anything, so limits applied
  to what it hands over come too late (a tag with megabytes of attributes costs gigabytes).
- `html.ts` must stay linear in its input: no pattern of the form "anything up to a closing marker" over
  imported text (the caption conversion walks with `indexOf`). `html-plan.test.ts` has time budgets.
- `html.ts`: imported HTML goes through `sanitizeImportedHtml` (allow-list); titles and names through
  `plainText`. Nothing from an export is stored without one of the two.
- `imports.service.ts`: upload turns the stream into `ContentImportItem` rows and a report (**the file is never
  stored**: media storage is public). `run()` writes content through `PostsService` / `PagesService` inside
  `runWithHookActor`, so validation and hooks apply. One run at a time per import (`runnerId`, `heartbeatAt`).
  Cancel is the conditional update after each item. Payloads are cleared when an import completes.
- Re-runs: `importRef` (`blog:<host>:<id>`) on `Post`, `Page`, `Media` (carried in packages as `import_ref`).
  An update to something published goes in as a draft over it and leaves author and terms; unchanged items are
  not written. Rows are claimed (`working`) before they are worked; a row a dead run left is a `retry` and
  takes up what that run made.
- Redirects: created only where nothing is (`addressesInUse`), never with `recordMove`.
- Media: `fetchSourceFile` only from the source host, redirects re-checked, through `outboundRequest`.
- Routes `/v2/admin/imports/` (Admin). The upload is the raw request body (`application/xml`), not multipart.
- Job `content-import` (`api/src/jobs/content-import/`), with a daily purge of old imports.
- Admin UI: `settings/import/page.tsx`. The upload path is the one path left out of the Admin middleware's
  matcher (a body that passes the middleware is held in memory and cut at 10 MB); the content proxy runs the
  middleware's checks for it (`isImportUpload`) and streams the body on. Keep the two in step.
- Docs: `website/src/content/docs/import-from-a-blog.md`.

## Members-only content (spec 073)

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

## SEO variables (spec 072)

- The table and the resolver are in the MIT forms package (`packages/forms/src/seo-variables.ts`,
  `resolveTextWith` in `variables.ts`), used by the API (`resolve-seo.ts`) and by the Admin UI's previews. One
  implementation: do not resolve variables anywhere else.
- A value is inserted as text and never scanned again. Text without variables is returned byte for byte, which
  is what keeps existing sites unchanged (`api/tests/unit/seo/variables.test.ts` checks every sample package).
- Templates are stored as written; `seo` in responses is resolved, `seo_fields` is not.
- **Stored content must not change.** An item's text is filled only for the fields listed in `seo.variables`,
  which `seoData()` (`seo-write.ts`) keeps at each save; never fill a stored value that is not on it. A type's
  `title_template` resolves through `fromTitleTemplate` (old names first, inserted raw).
- Unknown variables are refused when that text is saved: item values at parse (`template(...)` in
  `seo.schemas.ts`), type and site templates only when changed (`changedTemplateProblems` in the routes). The
  schemas for types and site settings take any text, because imports use them. A new SEO text field that reaches
  visitors must use `template(...)`, be in `SEO_TEMPLATE_FIELDS`, and be read with `filled(...)`.
- Tidying after an empty variable works on the template only; values are slotted in afterwards and never altered.

## Review notes on content (spec 071)

- `api/src/modules/notes/`: routes under `/v2/content/:contentType/:contentId/notes/` and
  `/v2/admin/content-notes/`. Write key only; **no delivery route may ever return notes**.
- Roles are checked in the API from the signed identity: Viewer reads, adds, replies; the author edits; Editor
  resolves and reopens; Admin deletes. The Admin proxy lets Viewers through for these paths
  (`cms-proxy-rules.ts`) and reads them with the write key (`proxy-path.ts`).
- Mentions are an explicit list of addresses, each checked against the environment's members, which the API gets
  from the Admin UI over a signed question (`modules/notes/members.ts` → `admin/src/app/api/internal/members`).
  No answer, no mentions (`503`). Never parse addresses out of note text.
- Webhooks carry who acted, never note text or mentions; hooks and mention mail carry the text.
- An anchor that no longer exists is worked out on read (`lostAnchors`) and never stored. Reads write nothing.
- Notes name their item by type and id without a foreign key: `hardDeleteById` deletes them, and complete backups
  carry their text by natural key in their own `notes` section (`transfer/complete.ts`). **People are never in
  that section**: authors and mentions go in the encrypted `personal` section (`sensitive.ts`, `note_people`).
  A Replace import deletes the notes of the kinds it replaces (`import.service.ts`, `deleteKinds`).
- `/open/<environment>/…` keeps `?note=<id>`, and accepts `*` as a whole path segment.

## Generated share cards (spec 070)

- `api/src/modules/share-cards/`: `plan.ts` (what a card shows and its hash; pure), `scripts.ts` (which characters
  the bundled fonts cover, read from their character maps, never from a table of Unicode blocks), `colors.ts` (theme colours with a 4.5:1 floor), `fonts.ts` + `woff.ts` (unpack the
  `@fontsource` WOFF files to a private temp folder and point `FONTCONFIG_FILE` at it **before** `sharp` loads),
  `draw.ts` (the 1200×630 PNG), `reconcile.ts` (draw missing and changed cards, remove unwanted ones),
  `request.ts` (ask for a reconcile; never throws), `lookup.ts` (`withCards` for the read path), routes under
  `/v2/admin/seo/share-cards/`.
- **Nothing is drawn during a read.** `resolveSeo` takes the card URL as a parameter; `withCards` loads ready rows.
- A trigger only calls `requestShareCards(organizationId)`. It is already called from `emitContentEvent`, the
  content worker, scheduled publishing, site settings, page type and collection changes, and imports. **A new way
  to change published content must call it** (or emit a content event).
- `sharp` is imported only inside `draw.ts`, lazily. Importing it anywhere else in the API before the fonts are
  prepared makes Linux draw empty boxes.
- Fonts cover Latin, Greek, Cyrillic, Arabic, Hebrew and emoji. No CJK (Brent, 19 December 2026): such titles get
  a `skipped` row. Adding a font package is a new licence exception: ask first.
- `SHARE_CARDS` = `queue` | `inline` | `off`; off in tests unless set. macOS draws with system fonts as fallback,
  so it hides a missing glyph: after changing fonts or drawing, run the fresh-install proof
  (`e2e/fresh-install/070-share-cards.mjs` with `SAVE_CARDS=<folder>`) and look at the cards it saves.
- One card that fails to draw is recorded (`skipped`, `draw_failed`) and the run goes on; only storage errors
  fail a job. A file is deleted only when no row points at it.

## Two-factor sign-in, sign-in links, captcha (spec 069)

Admin UI only. The auth library's `twoFactor`, `magicLink` and `captcha` plugins, configured in
`admin/src/lib/two-factor/plugins.ts`; what the library does not do is in `security.ts` (called from the auth hooks).

- **The rule** is one function, `twoFactorStanding` (`standing.ts`): a person with two-factor owes the code on
  every session (`Session.twoFactorVerifiedAt`); a person without it must enrol when they are a super admin or
  the request carries a tenant with `Tenant.requireTwoFactor`. The demo visitor is exempt.
- **Enforced in the middleware** (`gate.ts` `gateRequest`, Node runtime, one session query per request): pages
  redirect to `/two-factor` or `/two-factor/setup`, API calls get 403 `TWO_FACTOR_REQUIRED`. Checked again where
  a tenant is entered without its id in the address (`tenantEntryResponse` in the tenant switch and the three
  API proxies). The same look-up signs out a cookie whose session row is gone (401 `SESSION_ENDED`): the
  library's five-minute cookie cache would otherwise keep a deleted session alive. **A new route that enters a tenant some other way must call it.** `standingExempt` lists the
  paths that stay open: keep it short.
- **Added around the library**: backup codes are stored as HMACs (`codes.ts`; the typed code is hashed before the
  library compares), an accepted authenticator code cannot be used again (`TwoFactorUsedCode`), a session from
  Google or a sign-in link gets the same lock after ten wrong codes, per-IP and per-account rate limits
  (`AUTH_LIMITS`, in memory), and the library's own turn-off, emailed codes and trusted devices are closed
  (`CLOSED_PATHS`). Turning off is `POST /api/two-factor/disable` and needs a current code.
- **Sign-in links** never create an account (`disableSignUp`), and the email is sent in the background so that
  the answer takes the same time for an unknown address.
- **Local switches**, each honoured only with `ALLOW_INSECURE_DEFAULT_SECRETS=true`:
  `REQUIRE_SUPER_ADMIN_TWO_FACTOR=false` (root compose sets it) and `AUTH_RATE_LIMITS=off` (the e2e stack).
- **Tests** run the real library on an in-memory database: `admin/tests/helpers/test-auth.ts`,
  `tests/unit/two-factor/sign-in.test.ts`. A library upgrade that changes how backup codes are compared or how a
  hook changes the body shows up there.

## Form reviews (spec 068)

A pipeline's `review` step has outcomes (approve, reject, the step's own, request changes), a `mode` (`any`,
`all`, `{ quorum }`) and per-reviewer email links.

- **Rules** (what a step offers, how decisions add up): `packages/forms/src/review.ts`, shared by the API and
  the designer. Tokens and round ids: `api/src/modules/forms/review.ts`.
- **Who may decide**: `api/src/modules/forms/review.service.ts` (`authorize`). A named reviewer of the round
  **and** Editor or above in that environment, from the signed identity (`requestActor`), never from the body.
  Super admins yes (recorded). A bare write key yes (recorded as the key). The forms proxy sends
  `identityHeaders` for this. **A link token carries intent, never authority.**
- **No way round for Editors**: `assertEnvironmentAdmin` (403 `ADMIN_REQUIRED`) guards a rerun while a review
  waits or from part way past one (`rerunSubmission`), and changing the steps of a pipeline that has or had a
  review step (`updateForm`). A round keeps the step's settings it started with (`review.config`). Someone who
  was not asked (super admin, key) does not vote: their decision is an override that ends the step.
- **One writer at a time** for `FormSubmission.pipeline`: `api/src/modules/forms/lock.ts` (`withPipelineLock`,
  `tryPipelineLock`), a ten-minute lease in the row, not a database lock. Decisions, reminders, step retries,
  reruns, resumed delays and resubmissions take it and re-read the state. **Take it in any new code that reads
  the pipeline state, does something slow and writes it back.** `runPipelineNow` itself does not take it.
- **Request changes** reuses save-and-continue drafts (`changes.ts`, `public.service.ts` `waitingForChanges`): the
  same response gets the new answers and returns to the same step. State: `waiting: 'changes'`, `rounds`.
  A draft whose `submissionId` is a response that is **not** `partial` is such a link: it never creates or
  overwrites anything else (409 `CHANGES_NOT_WAITING`), and saving it never touches the response.
- **Members**: the API does not know who is a member. It asks the Admin UI (`POST /api/internal/reviewers`,
  signed with `PROVISIONING_SECRET`, `ADMIN_INTERNAL_URL`; the answer is signed too, bound to the question);
  the designer asks `POST /api/reviewers`.
- `/open/<environment>/…` and the middleware keep `decide` and `t` of an action link, and nothing else. **GET
  decides nothing**; the response page asks for a confirmation.
- Test stacks catch mail with `e2e/mail-catcher` (`RESEND_API_URL`).

## Process hooks (spec 067)

Hooks run around an action: `announce` (after), `transform` (before, changes the input), `gate` (before, can
refuse; nothing is written). Contract version 1; `website/src/content/docs/hooks.md` is the public description.

- **Events** `<area>:<resource>:<stage>_<action>`: `api/src/shared/hooks/events.ts` (`HOOK_EVENTS`, 35) and the
  same list in `packages/client/src/hooks.ts`; a test keeps them equal. **Adding or renaming an event is a
  contract change.**
- **Runner** `api/src/shared/hooks/runner.ts`: `runBefore` (transforms by priority then name, then gates;
  throws `HookRefusedError`, 422 `HOOK_REFUSED`), `runAfter` (never throws). Every gate decision is audited
  (`hooks.gate.allowed|refused|failed`), never with the payload.
- **Where they fire**: the three content services' `create`/`update`/`delete` wrap `createNow`/`updateNow`/
  `deleteNow` (`api/src/modules/content/hooks.ts`), so routes, bulk operations, workflow approval and duplicates
  are covered; scheduled publishing calls the gate itself. Forms: `api/src/modules/forms/hooks.ts`. **A new way
  of writing content must go through the service methods, not Prisma, or it skips the hooks.** Imports and
  restores deliberately do.
- **A changed input** is parsed strictly by the route's own schema (`*.schemas.ts`) and may not change `slug`,
  `page_type`, `key`, `locale`, `status`, `author` (`checkedInput`). A bad result is dropped, not fatal.
- **Code modules** (`HOOKS_DIR`, `HOOKS_ENABLED`, `HOOKS_TIMEOUT_MS`): each file runs in its own worker thread
  with an empty environment (`module-host.ts`); a timeout ends the thread. A listed module that cannot load
  stops the API and the worker. Not a sandbox against hostile code.
- **HTTP gates** (`HookGate`, `api/src/modules/hooks/`): per environment, Admin role, `/v2/admin/hooks/…`; secret
  shown once; `fail_mode` `closed` by default; no retry, no redirects, no cache of gates.
- **Forms** have a `hook` pipeline step (calls a gate by id or a code hook by name; gives `allow`, `message`
  and captures).
- Admin UI: Settings → Hooks. Examples: `samples/hooks/`.

## Security hardening (December 2026)

New settings (names and defaults fixed across API, Admin UI, compose and deploy templates):

| Variable | Where | Default | Notes |
|----------|-------|---------|-------|
| `ALLOW_INSECURE_DEFAULT_SECRETS` | API, Admin | unset / false | `true` only for local compose; production refuses known default secrets |
| `ADMIN_SIGNUP` | Admin | `invite` | `open` allows public registration |
| `LEGACY_ADMIN_AUTH` | API | `false` | enables legacy `/v2/admin/auth` login and JWT acceptance when true; `POST …/register` is removed |
| `METRICS_TOKEN` | API | unset | when set, `/metrics` needs `Authorization: Bearer <token>`; in production with no token, `/metrics` returns 404 |
| `OUTBOUND_ALLOWED_HOSTS` | API | unset | host names / `.suffix` / CIDR exempt from the private-address refusal for webhooks and media-from-URL (enforced in production) |
| `WEBHOOK_ALLOWED_HOSTS` | API | unset | when set, the complete list of hosts webhooks may call (host names / `.suffix`); webhooks also need https in production |
| `VISITOR_IP_TRUSTED_PROXIES` | API | unset | callers that may send `X-Loomwork-Visitor-IP` (addresses, CIDRs or `private`); unset = any caller with a key |
| `RATE_LIMIT_STORE` | API | `redis` in production, else `memory` | where rate-limit counts live; Redis shares them between replicas |
| `LOOMWORK_TRUSTED_PROXY_HOPS` | site servers | `1` | how many proxy hops to skip when deriving `X-Loomwork-Visitor-IP` |
| `LOOMWORK_TRUST_CF_CONNECTING_IP` | site servers | false | use `CF-Connecting-IP` only when true |
| `BIND_ADDRESS` | compose | `127.0.0.1` | host side of every published port |
| `AUTH_CAPTCHA_PROVIDER`, `AUTH_CAPTCHA_SITE_KEY`, `AUTH_CAPTCHA_SECRET_KEY` | Admin | unset | captcha on the sign-in pages (`turnstile`, `recaptcha`, `hcaptcha`); off unless all three are set |
| `REQUIRE_SUPER_ADMIN_TWO_FACTOR` | Admin | required | `false` lifts two-factor for super admins, only with `ALLOW_INSECURE_DEFAULT_SECRETS=true` (root compose) |
| `AUTH_RATE_LIMITS` | Admin | on | `off` only with `ALLOW_INSECURE_DEFAULT_SECRETS=true` (the e2e stack) |
| `HOOKS_DIR`, `HOOKS_ENABLED` | API, worker | unset | folder of code hooks, and the files in it to load (spec 067); a listed file that cannot load stops startup |
| `HOOKS_TIMEOUT_MS` | API, worker | `2000` | default timeout of a code hook; at most `10000` |
| `ADMIN_INTERNAL_URL` | API, worker | `ADMIN_PUBLIC_URL` | where the API asks the Admin UI which form reviewers can decide (spec 068) |
| `FORMS_TOKEN_SECRET` | API, worker | `JWT_SECRET` | signs form tokens and review action links |
| `RESEND_API_URL` | API, worker | Resend | a service that speaks the Resend API (a relay, or a test stack's mail catcher) |

Security contact: `info@loomwork.link` (see `SECURITY.md`).

## Open Source Launch (December 2026)

Roadmap: `specs/038-open-source-launch-roadmap.md`. Implemented: 039 (SEO, sharing, JSON-LD, AEO), 041 (storage
adapters), 049 (per-environment provisioning and isolation), 050 (export, backup, restore). Also: `@loomwork-cms/client`
and `Loomwork.Client`, sample content (`samples/`), one-command Docker run, demo stack (`pnpm demo`), deployment
templates (`deploy/`), website and developer guide (`website/`), marketing kit (`marketing/`), Playwright e2e
(`pnpm test:e2e`), DB-backed API tests (`pnpm --filter api test:db`, `cms_test` only).

Rules learned the hard way:
- Never mention the third-party CMS product this API was modeled on, anywhere (code, docs, samples, tests).
- Dependencies stay permissive (MIT/Apache/BSD/ISC): copyleft would reach the MIT packages and block the commercial
  license. Never describe Loomwork as MIT as a whole; say AGPL-3.0 server, MIT clients and starters.
- DB tests must only ever touch databases whose names end in `_test`; the setup enforces it.
- Keys are always `cms_(read|write)_` + 32 hex; drafts (`preview=1`) need a write key.
