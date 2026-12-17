# 019 - Admin UI Overview

## Summary

The Admin UI is a separate Next.js application that provides a web interface for managing the CMS. It handles user authentication, multi-tenancy with environments, and content management through the CMS API.

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Admin UI (Next.js)                      │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                     BetterAuth                           │   │
│  │          (Google OAuth + Email/Password)                 │   │
│  └─────────────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                    Admin Database                        │   │
│  │  Users | Tenants | Environments | API Keys | Memberships │   │
│  └─────────────────────────────────────────────────────────┘   │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                     API Proxy                            │   │
│  │            (Injects environment API key)                 │   │
│  └─────────────────────────────────────────────────────────┘   │
└───────────────────────────────┬─────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                         CMS API (Fastify)                       │
│  ┌─────────────────────────────────────────────────────────┐   │
│  │                    Content Database                      │   │
│  │  Pages | Posts | Collections | Media (scoped by tenant)  │   │
│  └─────────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────────┘
```

## Technology Stack

| Component | Technology |
|-----------|------------|
| Framework | Next.js 14+ (App Router) |
| UI Components | shadcn/ui + Tailwind CSS |
| Authentication | BetterAuth |
| State Management | TanStack Query |
| Forms | React Hook Form + Zod |
| Email | Resend |
| Database | PostgreSQL (Prisma) |

## Multi-Tenant Model

```
Super Admin
    │
    ├── Can manage ALL tenants and users
    │
    ▼
Tenant (Client Organization)
    │
    ├── Owner (billing, settings, can delete)
    │
    ├── Environment: Development 🟢
    │   ├── API Keys (Read + Write)
    │   └── Content (isolated)
    │
    ├── Environment: Staging 🟡
    │   ├── API Keys (Read + Write)
    │   └── Content (isolated)
    │
    └── Environment: Production 🔴
        ├── API Keys (Read + Write)
        └── Content (isolated)
```

## User Roles & Permissions

Users can have different roles per tenant, and can override roles per environment:

| Role | Scope | Capabilities |
|------|-------|--------------|
| Super Admin | System | Manage all tenants, users, system settings |
| Owner | Tenant | Full control, billing, delete tenant |
| Admin | Tenant | Manage team, settings, schemas, API keys |
| Editor | Tenant | Create, edit, delete content |
| Viewer | Tenant | Read-only access to content |

**Environment Overrides**: A user might be an Editor at the tenant level but have Viewer-only access to Production.

## Admin UI Specs

| Spec | Description |
|------|-------------|
| [020-admin-ui-architecture](./020-admin-ui-architecture.md) | Project structure, layouts, navigation |
| [021-multi-tenant-schema](./021-multi-tenant-schema.md) | Database schema for tenants, environments, memberships |
| [022-admin-authentication](./022-admin-authentication.md) | BetterAuth setup, Google OAuth, CLI bootstrap |
| [023-user-management](./023-user-management.md) | Invites, team management, permissions |
| [024-tenant-environment-management](./024-tenant-environment-management.md) | Tenant CRUD, environment management |
| [025-content-management-ui](./025-content-management-ui.md) | Content editors, field renderers |
| [026-api-key-management](./026-api-key-management.md) | API key creation, display, revocation |

## Implementation Order

```
Phase 1: Foundation
├── 021 Multi-Tenant Schema
├── 020 Admin UI Architecture (project setup)
└── 022 Authentication

Phase 2: Core Management
├── 024 Tenant & Environment Management
├── 023 User Management
└── 026 API Key Management

Phase 3: Content UI
└── 025 Content Management UI
```

## Key User Flows

### First-Time Setup
1. Run `pnpm admin:create` to create super admin
2. Super admin logs in
3. Creates first tenant with owner email
4. Owner receives invite, registers, logs in
5. Owner sees default environments (dev/staging/prod)
6. Owner can manage team, API keys, content

### Daily Content Management
1. User logs in (Google or email/password)
2. Selects tenant (if member of multiple)
3. Selects environment (Development by default)
4. Creates/edits content
5. Content auto-saves as draft
6. Publishes when ready

### Environment Switching
1. User working in Development
2. Clicks environment switcher
3. Selects Production
4. Environment indicator turns red
5. Destructive actions require confirmation
6. All content operations now use Production API keys

## Environment Variables (Admin UI)

```bash
# App
NEXT_PUBLIC_APP_URL=http://localhost:3001

# Database (Admin)
ADMIN_DATABASE_URL=postgresql://user:pass@localhost:5432/cms_admin

# CMS API
CMS_API_URL=http://localhost:3000

# Authentication
BETTER_AUTH_SECRET=your-secret
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret

# Email
RESEND_API_KEY=re_xxxxx
EMAIL_FROM=noreply@yourcms.com
```

## Directory Structure

```
admin/
├── src/
│   ├── app/
│   │   ├── (auth)/           # Login, register, invite
│   │   ├── (dashboard)/      # Main app with sidebar
│   │   ├── admin/            # Super admin pages
│   │   └── api/              # API routes + proxy
│   ├── components/
│   │   ├── ui/               # shadcn/ui
│   │   ├── layout/           # Sidebar, header, switchers
│   │   ├── content/          # Content editors, fields
│   │   └── shared/           # Common components
│   ├── lib/
│   │   ├── auth.ts           # BetterAuth config
│   │   ├── cms-api.ts        # CMS API client
│   │   └── email.ts          # Resend client
│   └── services/             # Business logic
├── prisma/
│   └── schema.prisma         # Admin database
└── scripts/
    └── create-admin.ts       # CLI for super admin
```

## Security Considerations

1. **API Keys**: Never exposed to browser, proxied server-side
2. **Production Safety**: Confirmation dialogs for destructive actions
3. **Session Context**: Tenant/environment stored in session
4. **Role Checks**: Server-side validation on all operations
5. **Audit Logging**: Track all sensitive operations

## Success Criteria

- [ ] Super admin can be created via CLI
- [ ] Users can sign in with Google or email/password
- [ ] Users can belong to multiple tenants
- [ ] Users can have different roles per environment
- [ ] Tenant/environment switcher works
- [ ] Content operations use correct environment API keys
- [ ] Invites flow works end-to-end
- [ ] API keys shown once at creation
- [ ] Production environment visually distinct
- [ ] All field types editable in UI
