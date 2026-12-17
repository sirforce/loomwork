# 000 - Implementation Overview

## Project Summary

A headless CMS consisting of two applications:

1. **CMS API**: RESTful content API
2. **Admin UI**: Web interface for managing tenants, users, and content

## Technology Stack

### CMS API

| Layer | Technology |
|-------|------------|
| Runtime | Node.js 20+ |
| Language | TypeScript 5.x |
| Framework | Fastify 4.x |
| Database | PostgreSQL 15+ |
| ORM | Prisma |
| Validation | Zod |
| Job Queue | BullMQ (Redis) |
| Media Storage | Cloudinary |
| Authentication | API Tokens |

### Admin UI

| Layer | Technology |
|-------|------------|
| Framework | Next.js 14+ (App Router) |
| Language | TypeScript 5.x |
| UI Components | shadcn/ui + Tailwind CSS |
| Authentication | BetterAuth (Google + credentials) |
| State | TanStack Query |
| Forms | React Hook Form + Zod |
| Email | Resend |

## Implementation Order

### Phase 1: CMS API Foundation
```
├── 001-project-setup-architecture    [No deps]
├── 002-database-schema               [001]
└── 003-authentication                [001, 002]
```

### Phase 2: Core Content APIs
```
├── 004-pages-api                     [001, 002, 003]
├── 005-collections-api               [001, 002, 003, 004*]
├── 006-blog-posts-api                [001, 002, 003]
└── 011-async-job-processing          [001, 002]
```

### Phase 3: API Supporting Features
```
├── 007-media-api                     [001, 002, 003]
├── 008-webhooks                      [001, 002, 003, 004, 005, 006]
├── 009-feeds-api                     [001, 002, 003, 006]
├── 012-localization                  [001, 002, 004, 005, 006]
└── 018-monitoring-observability      [001, 011]
```

### Phase 3.5: Content Workflow Features
```
├── 013-version-history               [001, 002, 004, 005, 006]
├── 014-content-scheduling            [001, 002, 011, 013]
├── 015-content-workflow              [001, 002, 013, 023]
├── 016-preview-urls                  [013, 014, 015, 022]
└── 017-bulk-operations               [001, 002, 011, 013, 015]
```

### Phase 4: Admin UI Foundation
```
├── 028-development-environment       [Monorepo, Docker, ports]
├── 019-admin-ui-overview             [Overview document]
├── 020-admin-ui-architecture         [028]
├── 021-multi-tenant-schema           [Extends 002]
└── 022-admin-authentication          [020, 021]
```

### Phase 5: Admin UI Features
```
├── 023-user-management               [020, 021, 022]
├── 024-tenant-environment-management [020, 021, 022]
├── 026-api-key-management            [020, 021, 024]
├── 027-audit-logging                 [021, all content specs]
├── 029-theming-branding              [020, 021]
└── 025-content-management-ui         [020-024, API specs]
```

### Phase 6: Cross-Cutting & Quality
```
├── 033-api-documentation             [All API specs]
├── 034-api-key-rotation              [003, 026]
├── 035-security-access-control       [003, 021, 022]
├── 036-admin-ui-guidelines           [020, 025]
└── 037-integration-testing           [All specs]
```

* 005-collections-api shares reference resolution code with 004-pages-api

## Dependency Graph

```
001 ─┬─► 002 ─┬─► 003 ─┬─► 004 ─┬─► 005
     │        │        │        │
     │        │        ├─► 006 ─┼─► 008
     │        │        │        │
     │        │        ├─► 007  │
     │        │        │        │
     │        │        └─► 010  │
     │        │                 │
     │        └─► 011           │
     │                          │
     └──────────────────────────┴─► 009
                                │
                                └─► 012
```

## Spec Files

### CMS API Specs (001-018)

| # | Spec | Description |
|---|------|-------------|
| 001 | project-setup-architecture | Fastify, TypeScript, Docker setup |
| 002 | database-schema | Prisma schema, migrations |
| 003 | authentication | API tokens, middleware |
| 004 | pages-api | Pages CRUD, components, references |
| 005 | collections-api | Collections CRUD, simpler than pages |
| 006 | blog-posts-api | Posts, authors, categories, tags, search |
| 007 | media-api | Cloudinary integration, uploads |
| 008 | webhooks | Event delivery system |
| 009 | feeds-api | RSS, Atom, Sitemap generation |
| 010 | admin-dashboard-api | API for schema/settings management |
| 011 | async-job-processing | BullMQ workers |
| 012 | localization | Multi-locale content |
| 013 | version-history | Content versioning, comparison, rollback |
| 014 | content-scheduling | Publish dates, expiration, recurring windows |
| 015 | content-workflow | Multi-stage approval pipelines |
| 016 | preview-urls | Shareable preview links, gated access, feedback |
| 017 | bulk-operations | Batch publish, delete, update, export |
| 018 | monitoring-observability | Health checks, metrics, logging, alerting |

### Admin UI Specs (019-032)

| # | Spec | Description |
|---|------|-------------|
| 019 | admin-ui-overview | Overview and architecture summary |
| 020 | admin-ui-architecture | Next.js project structure, layouts |
| 021 | multi-tenant-schema | Tenants, environments, memberships |
| 022 | admin-authentication | BetterAuth, Google OAuth, CLI bootstrap |
| 023 | user-management | Invites, team management, permissions |
| 024 | tenant-environment-management | Tenant/environment CRUD |
| 025 | content-management-ui | Content editors, field renderers |
| 026 | api-key-management | API key creation, display, revocation |
| 027 | audit-logging | Comprehensive audit trail for all operations |
| 028 | development-environment | Docker, ports, monorepo setup |
| 029 | theming-branding | Light/dark mode, tenant branding |
| 030 | deep-linking-collaboration | Bookmarkable URLs, sharing, access control |
| 031 | super-admin-reporting | Platform stats, tenant reports, exports |
| 032 | backup-restore | Environment/tenant/platform backup & restore |

### Cross-Cutting Specs (033-037)

| # | Spec | Description |
|---|------|-------------|
| 033 | api-documentation | OpenAPI 3.1, Scalar docs viewer, SDK examples |
| 034 | api-key-rotation | Primary/secondary keys, time-limited rotation |
| 035 | security-access-control | Token-level access, data isolation, audit |
| 036 | admin-ui-guidelines | Input types, Tiptap editor, responsive design |
| 037 | integration-testing | API client validation, data seeding, e2e |

## Multi-Tenant Architecture

```
Super Admin (system-wide)
    │
    └── Tenant (client organization)
            │
            ├── Owner/Admin/Editor/Viewer (per-environment roles)
            │
            ├── Environment: Development 🟢
            │   ├── Read API Key
            │   ├── Write API Key
            │   └── Content (isolated)
            │
            ├── Environment: Staging 🟡
            │   └── ...
            │
            └── Environment: Production 🔴
                └── ...
```

- **Tenants**: Client organizations (e.g., "Acme Corp")
- **Environments**: Isolated content spaces (dev/staging/prod)
- **API Keys**: Scoped to environments, not tenants
- **Users**: Can belong to multiple tenants with different roles
- **Role Overrides**: Can have different roles per environment

## API Compatibility Goals

The API should be compatible with:
- JavaScript API client
- Other language SDKs (Python, Ruby, PHP, etc.)

### Key Compatibility Requirements

1. **URL Structure**: `/v2/` prefix, trailing slashes required
2. **Authentication**: `auth_token` query param or `Authorization` header
3. **Response Format**: Stable, documented JSON structure
4. **Async Writes**: 202 Accepted for POST/PATCH/DELETE
5. **Pagination**: `meta.count`, `meta.previous_page`, `meta.next_page`
6. **Reference Levels**: `levels` parameter (1-5)
7. **Preview Mode**: `preview=1` for draft content

## Environment Variables

### CMS API (`api/.env`)

```bash
# Server
PORT=3000
HOST=0.0.0.0
NODE_ENV=development

# Database (Content)
DATABASE_URL=postgresql://user:pass@localhost:5432/cms_content

# Redis
REDIS_URL=redis://localhost:6379

# Cloudinary
CLOUDINARY_CLOUD_NAME=your-cloud
CLOUDINARY_API_KEY=your-key
CLOUDINARY_API_SECRET=your-secret

# Admin DB connection (for API key validation)
ADMIN_DATABASE_URL=postgresql://user:pass@localhost:5432/cms_admin

# Optional
LOG_LEVEL=info
CORS_ORIGINS=http://localhost:3001
```

### Admin UI (`admin/.env`)

```bash
# App
NEXT_PUBLIC_APP_URL=http://localhost:3001

# Database (Admin)
ADMIN_DATABASE_URL=postgresql://user:pass@localhost:5432/cms_admin

# CMS API URL
CMS_API_URL=http://localhost:3000

# BetterAuth
BETTER_AUTH_SECRET=your-secret-key
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret

# Resend (Email)
RESEND_API_KEY=re_xxxxx
EMAIL_FROM=noreply@yourcms.com
```

## Development Commands

### CMS API (`api/`)

```bash
pnpm install          # Install dependencies
pnpm dev              # Start API server (hot reload)
pnpm dev:worker       # Start background workers
pnpm prisma migrate   # Run migrations
pnpm prisma db seed   # Seed test data
pnpm test             # Run tests
pnpm build            # Production build
```

### Admin UI (`admin/`)

```bash
pnpm install          # Install dependencies
pnpm dev              # Start Next.js (hot reload)
pnpm prisma migrate   # Run admin DB migrations
pnpm admin:create     # Bootstrap super admin (CLI)
pnpm test             # Run tests
pnpm build            # Production build
```

### Full Stack (Root)

```bash
docker-compose up     # Start all services (API, Admin, DBs, Redis)
```

## Recommended Implementation Approach

1. **Start with Phase 1** to establish foundation
2. **Implement 004-pages-api first** in Phase 2 (most complex, reusable patterns)
3. **Add 011-async-job-processing early** to support write operations
4. **Test with the JavaScript API client** after each content API is complete
5. **Add admin features last** as they're not required for API compatibility

## Success Criteria

### CMS API
- [ ] The JavaScript API client works with zero code changes
- [ ] All content types (Pages, Collections, Posts) fully functional
- [ ] Read operations fast (<100ms p95)
- [ ] Write operations reliable (async processing)
- [ ] Multi-locale support working
- [ ] Webhooks deliver reliably
- [ ] Media uploads via Cloudinary working
- [ ] Search returns relevant results
- [ ] Feeds validate against specs
- [ ] Content isolated by tenant + environment
- [ ] Version history tracks all content changes
- [ ] Content scheduling supports one-time and recurring windows
- [ ] Multi-stage workflow approvals functional
- [ ] Preview URLs shareable with gated access options
- [ ] Bulk operations process with progress tracking
- [ ] Health checks and metrics endpoints operational

### Admin UI
- [ ] Super admin bootstrapped via CLI
- [ ] Google OAuth and email/password login work
- [ ] Multi-tenant management functional
- [ ] Per-environment role overrides work
- [ ] API keys displayed once at creation
- [ ] Content editors support all field types
- [ ] Invite flow works end-to-end
- [ ] Production environment requires confirmation for destructive actions
- [ ] Tenant/environment switcher updates API context
- [ ] Version history panel with compare and restore
- [ ] Content calendar shows scheduled content
- [ ] Workflow dashboard shows pending approvals
- [ ] Preview sharing with email allowlist option
- [ ] Bulk selection and operations in content lists
- [ ] My assignments dashboard for reviewers
