# 027 - Audit Logging

## Dependencies
- 002-database-schema
- 021-multi-tenant-schema

## Overview

Comprehensive audit logging for all operations across both the CMS API and Admin UI. Logs capture who did what, where, and when for accountability, debugging, and compliance.

## Design Principles

1. **Intent over content**: Log what happened, not the full content
2. **Non-blocking**: Logging should not slow down operations
3. **Queryable**: Support filtering by actor, action, time, tenant
4. **Configurable retention**: Per-tenant retention policies
5. **Privacy-aware**: Never log sensitive data

## Audit Log Schema

### Database Table

```prisma
// Shared schema (both Admin and CMS databases)

model AuditLog {
  id              String   @id @default(cuid())
  timestamp       DateTime @default(now())

  // Actor (who)
  actorType       ActorType
  actorId         String?           // User ID or API key ID
  actorEmail      String?           // Denormalized for quick display

  // Action (what)
  action          String            // e.g., "content.page.created"
  category        AuditCategory     // For filtering
  outcome         AuditOutcome      @default(SUCCESS)

  // Resource (where)
  resourceType    String?           // e.g., "page", "user", "api_key"
  resourceId      String?
  resourceName    String?           // Denormalized (e.g., page title)

  // Context
  tenantId        String?
  environmentId   String?
  organizationId  String?           // For super admin actions

  // Request info
  ipAddress       String?
  userAgent       String?
  requestId       String?           // For correlation

  // Additional data (not sensitive)
  metadata        Json?             // Action-specific details

  @@index([tenantId, timestamp])
  @@index([actorId, timestamp])
  @@index([action, timestamp])
  @@index([resourceType, resourceId])
  @@index([timestamp])
}

enum ActorType {
  USER          // Authenticated user via Admin UI
  API_KEY       // API request with token
  SYSTEM        // Background jobs, scheduled tasks
  ANONYMOUS     // Unauthenticated (failed auth attempts)
}

enum AuditCategory {
  AUTH          // Login, logout, password changes
  CONTENT       // Pages, posts, collections CRUD
  MEDIA         // File uploads, deletions
  ADMIN         // User management, settings
  API_KEY       // Key creation, revocation
  WEBHOOK       // Webhook delivery events
  SYSTEM        // Background jobs, maintenance
}

enum AuditOutcome {
  SUCCESS
  FAILURE
  DENIED        // Permission denied
}
```

## Action Naming Convention

Format: `{category}.{resource}.{verb}`

### Auth Actions
```
auth.login.success
auth.login.failed
auth.logout
auth.password.changed
auth.password.reset_requested
auth.password.reset_completed
auth.email.verified
auth.session.expired
auth.mfa.enabled
auth.mfa.disabled
```

### Content Actions
```
content.page.created
content.page.updated
content.page.published
content.page.unpublished
content.page.deleted
content.page.viewed           # Optional: high volume

content.post.created
content.post.updated
content.post.published
content.post.deleted

content.collection.created
content.collection_item.created
content.collection_item.updated
content.collection_item.deleted
```

### Admin Actions
```
admin.user.invited
admin.user.created
admin.user.updated
admin.user.deleted
admin.user.role_changed

admin.tenant.created
admin.tenant.updated
admin.tenant.deleted

admin.environment.created
admin.environment.deleted

admin.settings.updated
```

### API Key Actions
```
api_key.created
api_key.revoked
api_key.expired
api_key.used                  # Optional: high volume
```

### Webhook Actions
```
webhook.created
webhook.updated
webhook.deleted
webhook.delivered
webhook.delivery_failed
```

## Logging Service

```typescript
// src/shared/audit/audit.service.ts

interface AuditLogInput {
  action: string;
  category: AuditCategory;
  outcome?: AuditOutcome;
  resourceType?: string;
  resourceId?: string;
  resourceName?: string;
  metadata?: Record<string, unknown>;
}

interface AuditContext {
  actorType: ActorType;
  actorId?: string;
  actorEmail?: string;
  tenantId?: string;
  environmentId?: string;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

class AuditService {
  private queue: AuditLogInput[] = [];
  private flushInterval: NodeJS.Timer;

  constructor() {
    // Batch writes every 100ms for performance
    this.flushInterval = setInterval(() => this.flush(), 100);
  }

  /**
   * Log an audit event (non-blocking)
   */
  async log(
    input: AuditLogInput,
    context: AuditContext
  ): Promise<void> {
    const entry = {
      ...input,
      ...context,
      timestamp: new Date(),
      id: generateId(),
    };

    // Add to queue for batch insert
    this.queue.push(entry);

    // Immediate flush if queue is large
    if (this.queue.length >= 100) {
      await this.flush();
    }
  }

  private async flush(): Promise<void> {
    if (this.queue.length === 0) return;

    const entries = this.queue.splice(0, this.queue.length);

    try {
      await prisma.auditLog.createMany({
        data: entries,
      });
    } catch (error) {
      // Log to stderr but don't throw - audit should not break operations
      console.error('Failed to write audit logs:', error);
      // Could also write to a backup file
    }
  }

  /**
   * Query audit logs with filtering
   */
  async query(params: AuditQueryParams): Promise<PaginatedResult<AuditLog>> {
    const where: Prisma.AuditLogWhereInput = {};

    if (params.tenantId) where.tenantId = params.tenantId;
    if (params.actorId) where.actorId = params.actorId;
    if (params.action) where.action = params.action;
    if (params.category) where.category = params.category;
    if (params.resourceType) where.resourceType = params.resourceType;
    if (params.resourceId) where.resourceId = params.resourceId;
    if (params.startDate || params.endDate) {
      where.timestamp = {};
      if (params.startDate) where.timestamp.gte = params.startDate;
      if (params.endDate) where.timestamp.lte = params.endDate;
    }

    const [logs, count] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip: params.offset,
        take: params.limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return { data: logs, total: count };
  }
}

export const auditService = new AuditService();
```

## Context Extraction

### Fastify Plugin (API)

```typescript
// src/shared/audit/audit.plugin.ts

import fp from 'fastify-plugin';

export const auditPlugin = fp(async (fastify) => {
  // Add request ID if not present
  fastify.addHook('onRequest', async (request) => {
    request.requestId = request.headers['x-request-id'] as string
      || generateRequestId();
  });

  // Extract audit context from request
  fastify.decorateRequest('auditContext', null);

  fastify.addHook('preHandler', async (request) => {
    request.auditContext = {
      actorType: request.apiKey ? 'API_KEY' : request.user ? 'USER' : 'ANONYMOUS',
      actorId: request.user?.id || request.apiKey?.id,
      actorEmail: request.user?.email,
      tenantId: request.tenant?.id,
      environmentId: request.environment?.id,
      ipAddress: request.ip,
      userAgent: request.headers['user-agent'],
      requestId: request.requestId,
    };
  });

  // Decorator for easy logging
  fastify.decorate('audit', (input: AuditLogInput) => {
    // Get context from current request
    const request = fastify.activeRequest;
    return auditService.log(input, request.auditContext);
  });
});
```

### Next.js Middleware (Admin UI)

```typescript
// src/lib/audit/audit-context.ts

import { headers } from 'next/headers';
import { auth } from '@/lib/auth';

export async function getAuditContext(): Promise<AuditContext> {
  const session = await auth.getSession();
  const headersList = headers();

  return {
    actorType: session ? 'USER' : 'ANONYMOUS',
    actorId: session?.user?.id,
    actorEmail: session?.user?.email,
    tenantId: session?.activeTenant?.id,
    environmentId: session?.activeEnvironment?.id,
    ipAddress: headersList.get('x-forwarded-for')?.split(',')[0]
      || headersList.get('x-real-ip')
      || 'unknown',
    userAgent: headersList.get('user-agent') || undefined,
    requestId: headersList.get('x-request-id') || generateRequestId(),
  };
}
```

## Usage Examples

### Content Creation

```typescript
// In pages service
async createPage(data: CreatePageInput) {
  const page = await prisma.page.create({ data });

  await auditService.log({
    action: 'content.page.created',
    category: 'CONTENT',
    resourceType: 'page',
    resourceId: page.id,
    resourceName: data.title,
    metadata: {
      pageType: data.pageType,
      status: data.status,
    },
  }, this.context);

  return page;
}
```

### Auth Events

```typescript
// In auth callbacks
async onLoginSuccess(user: User, method: string) {
  await auditService.log({
    action: 'auth.login.success',
    category: 'AUTH',
    resourceType: 'user',
    resourceId: user.id,
    metadata: { method }, // 'google' | 'credentials'
  }, {
    actorType: 'USER',
    actorId: user.id,
    actorEmail: user.email,
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
}

async onLoginFailed(email: string, reason: string) {
  await auditService.log({
    action: 'auth.login.failed',
    category: 'AUTH',
    outcome: 'FAILURE',
    metadata: { email, reason },
  }, {
    actorType: 'ANONYMOUS',
    ipAddress: request.ip,
    userAgent: request.headers['user-agent'],
  });
}
```

### API Key Usage (Optional - High Volume)

```typescript
// In API auth middleware
// Only log if explicitly enabled
if (config.auditApiKeyUsage) {
  await auditService.log({
    action: 'api_key.used',
    category: 'API_KEY',
    resourceType: 'api_key',
    resourceId: apiKey.id,
    metadata: {
      endpoint: request.url,
      method: request.method,
    },
  }, context);
}
```

## Retention & Cleanup

### Tenant Settings

```typescript
interface TenantAuditSettings {
  retentionDays: number;        // 30-365, default 90
  auditApiKeyUsage: boolean;    // Default false (high volume)
  auditContentViews: boolean;   // Default false (high volume)
}
```

### Cleanup Job

```typescript
// src/jobs/audit/cleanup.worker.ts

import { CronJob } from 'cron';

// Run daily at 3 AM UTC
const cleanupJob = new CronJob('0 3 * * *', async () => {
  // Get all tenants with their retention settings
  const tenants = await prisma.tenant.findMany({
    select: { id: true, settings: true },
  });

  for (const tenant of tenants) {
    const retentionDays = tenant.settings?.auditRetentionDays || 90;
    const cutoffDate = subDays(new Date(), retentionDays);

    const result = await prisma.auditLog.deleteMany({
      where: {
        tenantId: tenant.id,
        timestamp: { lt: cutoffDate },
      },
    });

    console.log(`Deleted ${result.count} audit logs for tenant ${tenant.id}`);
  }

  // Also clean up system-level logs (super admin actions)
  const systemCutoff = subDays(new Date(), 365); // 1 year for system
  await prisma.auditLog.deleteMany({
    where: {
      tenantId: null,
      timestamp: { lt: systemCutoff },
    },
  });
});

cleanupJob.start();
```

## Audit Log Viewer (Admin UI)

### List View

```
/settings/audit-log

┌─────────────────────────────────────────────────────────────────┐
│ Audit Log                                                       │
├─────────────────────────────────────────────────────────────────┤
│ Filters: [Date Range ▾] [Actor ▾] [Category ▾] [Action ▾]      │
├─────────────────────────────────────────────────────────────────┤
│ Timestamp            Actor           Action              Resource│
│ ────────────────────────────────────────────────────────────────│
│ 2024-01-20 15:30:00  jane@ex.com    page.created       Homepage │
│ 2024-01-20 15:28:00  api_key:prod   post.updated       Blog #12 │
│ 2024-01-20 15:25:00  john@ex.com    user.invited       sarah@ex │
│ 2024-01-20 15:20:00  jane@ex.com    login.success      -        │
└─────────────────────────────────────────────────────────────────┘
```

### Detail View

```
┌─────────────────────────────────────────────────────────────────┐
│ Audit Log Entry                                                 │
├─────────────────────────────────────────────────────────────────┤
│ Action: content.page.created                                    │
│ Timestamp: 2024-01-20 15:30:00 UTC                             │
│ Outcome: Success                                                │
│                                                                 │
│ Actor                                                           │
│ ├── Type: User                                                  │
│ ├── ID: usr_abc123                                              │
│ └── Email: jane@example.com                                     │
│                                                                 │
│ Resource                                                        │
│ ├── Type: page                                                  │
│ ├── ID: page_xyz789                                             │
│ └── Name: Homepage                                              │
│                                                                 │
│ Context                                                         │
│ ├── Tenant: Acme Corp                                           │
│ ├── Environment: Production                                     │
│ ├── IP: 192.168.1.100                                          │
│ └── Request ID: req_abc123xyz                                   │
│                                                                 │
│ Metadata                                                        │
│ {                                                               │
│   "pageType": "landing-pages",                                  │
│   "status": "draft"                                             │
│ }                                                               │
└─────────────────────────────────────────────────────────────────┘
```

## Deliverables

1. Audit log database schema
2. AuditService with batched writes
3. Fastify plugin for API context
4. Next.js helpers for Admin UI context
5. Cleanup job with per-tenant retention
6. Audit log viewer pages
7. Export functionality (CSV/JSON)
8. Test suite

## Acceptance Criteria

- [ ] All content CRUD operations logged
- [ ] All auth events logged
- [ ] All admin actions logged
- [ ] Actor correctly identified (user vs API key vs system)
- [ ] Tenant/environment context captured
- [ ] IP address and user agent logged
- [ ] Request ID for correlation
- [ ] No sensitive data in logs
- [ ] Batched writes for performance
- [ ] Per-tenant retention works
- [ ] Cleanup job runs daily
- [ ] Audit viewer with filtering
- [ ] Export to CSV/JSON
