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
- Workflow, bulk and preview-link management API routes need identities from the Admin UI (spec 051); they are not usable yet (those routes are unregistered until then)
- The breached-password check (see above)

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
