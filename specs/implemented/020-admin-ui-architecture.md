# 020 - Admin UI Architecture

## Dependencies
- 021-multi-tenant-schema (database changes)
- API specs (001-012)

## Overview

A separate web application for managing the CMS. Users log in, manage tenants and environments, create content, and administer the system. This UI communicates with the CMS API.

## Technology Stack

| Layer | Technology |
|-------|------------|
| Framework | Next.js 14+ (App Router) |
| Language | TypeScript 5.x |
| UI Components | shadcn/ui |
| Styling | Tailwind CSS |
| Authentication | BetterAuth |
| State Management | TanStack Query (React Query) |
| Forms | React Hook Form + Zod |
| Email | Resend |
| Icons | Lucide React |

## Why Next.js?

1. **Server Components**: Efficient data fetching, reduced client JS
2. **App Router**: Modern routing with layouts, loading states, error boundaries
3. **API Routes**: Proxy to CMS API, handle auth tokens securely
4. **Server Actions**: Form handling without separate API endpoints
5. **Built-in optimizations**: Image optimization, font loading, caching

## Project Structure

```
admin/
├── src/
│   ├── app/                          # Next.js App Router
│   │   ├── (auth)/                   # Auth layout group
│   │   │   ├── login/
│   │   │   ├── register/
│   │   │   ├── forgot-password/
│   │   │   └── layout.tsx
│   │   ├── (dashboard)/              # Dashboard layout group
│   │   │   ├── layout.tsx            # Sidebar, header, tenant/env selector
│   │   │   ├── page.tsx              # Dashboard home
│   │   │   ├── content/
│   │   │   │   ├── pages/
│   │   │   │   ├── posts/
│   │   │   │   └── collections/
│   │   │   ├── media/
│   │   │   ├── settings/
│   │   │   │   ├── team/
│   │   │   │   ├── api-keys/
│   │   │   │   ├── webhooks/
│   │   │   │   └── environments/
│   │   │   └── schemas/
│   │   │       ├── page-types/
│   │   │       └── collections/
│   │   ├── admin/                    # Super admin only
│   │   │   ├── tenants/
│   │   │   ├── users/
│   │   │   └── system/
│   │   ├── api/                      # API routes
│   │   │   ├── auth/[...betterauth]/
│   │   │   └── proxy/[...path]/      # Proxy to CMS API
│   │   └── layout.tsx                # Root layout
│   ├── components/
│   │   ├── ui/                       # shadcn/ui components
│   │   ├── layout/
│   │   │   ├── sidebar.tsx
│   │   │   ├── header.tsx
│   │   │   ├── tenant-switcher.tsx
│   │   │   └── environment-badge.tsx
│   │   ├── content/
│   │   │   ├── page-editor.tsx
│   │   │   ├── post-editor.tsx
│   │   │   ├── collection-editor.tsx
│   │   │   └── field-renderer.tsx
│   │   ├── media/
│   │   │   ├── media-library.tsx
│   │   │   └── upload-dialog.tsx
│   │   └── shared/
│   │       ├── data-table.tsx
│   │       ├── confirm-dialog.tsx
│   │       └── loading-state.tsx
│   ├── lib/
│   │   ├── auth.ts                   # BetterAuth config
│   │   ├── api-client.ts             # CMS API client
│   │   ├── email.ts                  # Resend client
│   │   └── utils.ts
│   ├── hooks/
│   │   ├── use-tenant.ts
│   │   ├── use-environment.ts
│   │   └── use-permissions.ts
│   └── types/
│       └── index.ts
├── prisma/
│   └── schema.prisma                 # Admin DB (users, tenants, etc.)
├── public/
├── .env.example
├── package.json
├── tailwind.config.ts
└── next.config.ts
```

## Architecture Decisions

### Separate Database

The Admin UI has its own database for:
- Users and authentication
- Tenants and environments
- User-tenant memberships
- API key management (keys stored here, used against CMS API)

The CMS API database stores content, scoped by `tenant_id` and `environment_id`.

### API Proxy Pattern

The Admin UI proxies requests to the CMS API:

```typescript
// src/app/api/proxy/[...path]/route.ts

export async function GET(request: Request, { params }: { params: { path: string[] } }) {
  const session = await auth();
  if (!session) return new Response('Unauthorized', { status: 401 });

  // Get current environment's API key from session/context
  const apiKey = await getActiveApiKey(session);

  const cmsUrl = `${process.env.CMS_API_URL}/v2/${params.path.join('/')}`;

  const response = await fetch(cmsUrl, {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
  });

  return response;
}
```

Benefits:
- API keys never exposed to browser
- Centralized auth checking
- Can add audit logging
- Rate limiting at proxy level

### Session Context

User session includes:
```typescript
interface SessionContext {
  user: {
    id: string;
    email: string;
    name: string;
    isSuperAdmin: boolean;
  };
  activeTenant: {
    id: string;
    name: string;
    slug: string;
  } | null;
  activeEnvironment: {
    id: string;
    name: string;
    type: 'development' | 'staging' | 'production';
  } | null;
  role: 'owner' | 'admin' | 'editor' | 'viewer' | null;
}
```

### Environment Indicator

Always visible header showing:
```
┌─────────────────────────────────────────────────────────────┐
│ 🏢 Acme Corp  ▾  │  🌿 Development  ▾  │  [User Menu]       │
└─────────────────────────────────────────────────────────────┘
```

Color-coded environment badges:
- Development: Green
- Staging: Yellow/Orange
- Production: Red (with confirmation dialogs for destructive actions)

## Page Layouts

### Auth Pages (Unauthenticated)
- Centered card layout
- Logo + form
- OAuth buttons + email/password

### Dashboard Pages (Authenticated)
```
┌────────────────────────────────────────────────────────────────┐
│ Header: Tenant Switcher | Env Switcher | Search | User Menu    │
├──────────┬─────────────────────────────────────────────────────┤
│          │                                                     │
│ Sidebar  │  Main Content Area                                  │
│          │                                                     │
│ - Home   │  ┌─────────────────────────────────────────────┐   │
│ - Content│  │  Page Title              [Actions]          │   │
│   - Pages│  ├─────────────────────────────────────────────┤   │
│   - Posts│  │                                             │   │
│   - Coll.│  │  Content                                    │   │
│ - Media  │  │                                             │   │
│ - Schema │  │                                             │   │
│ - Settings  │                                             │   │
│          │  │                                             │   │
│          │  └─────────────────────────────────────────────┘   │
└──────────┴─────────────────────────────────────────────────────┘
```

### Super Admin Pages
- Separate layout without tenant context
- Full-width tables for user/tenant management

## Key Features by Role

| Feature | Super Admin | Owner | Admin | Editor | Viewer |
|---------|-------------|-------|-------|--------|--------|
| Manage all tenants | ✓ | - | - | - | - |
| Manage all users | ✓ | - | - | - | - |
| System settings | ✓ | - | - | - | - |
| Create environments | - | ✓ | - | - | - |
| Billing/subscription | - | ✓ | - | - | - |
| Invite team members | - | ✓ | ✓ | - | - |
| Manage API keys | - | ✓ | ✓ | - | - |
| Manage schemas | - | ✓ | ✓ | - | - |
| Create/edit content | - | ✓ | ✓ | ✓ | - |
| Delete content | - | ✓ | ✓ | ✓ | - |
| View content | - | ✓ | ✓ | ✓ | ✓ |
| View analytics | - | ✓ | ✓ | ✓ | ✓ |

## Navigation Structure

### Sidebar (Tenant Context)
```
Content
├── Pages
├── Blog Posts
├── Collections

Media
└── Library

Schema
├── Page Types
└── Collections

Settings
├── Team
├── API Keys
├── Webhooks
└── Environments
```

### User Menu
```
[Avatar] Jane Smith
├── Profile
├── Switch Tenant →
│   ├── Acme Corp ✓
│   └── Beta Inc
├── Preferences
└── Sign Out
```

### Super Admin Menu (if applicable)
```
Admin
├── All Tenants
├── All Users
├── System Health
└── Audit Logs
```

## Deliverables

1. Next.js project initialization with App Router
2. shadcn/ui setup and base components
3. BetterAuth configuration
4. Layout components (sidebar, header, tenant switcher)
5. Authentication pages
6. Route protection middleware
7. API proxy routes
8. Session context provider
9. Environment-aware styling

## Acceptance Criteria

- [ ] Next.js 14+ with App Router configured
- [ ] shadcn/ui components installed
- [ ] Tailwind CSS configured with custom theme
- [ ] BetterAuth working with Google + credentials
- [ ] Layout renders with sidebar and header
- [ ] Tenant/environment switchers functional
- [ ] API proxy securely forwards requests
- [ ] Role-based route protection works
- [ ] Environment visually indicated at all times
- [ ] Responsive design for tablet+ (desktop-first admin)
