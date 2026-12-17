# 035 - Security & Access Control

## Dependencies
- 003-authentication
- 021-multi-tenant-schema
- 022-admin-authentication
- 034-api-key-rotation

## Overview

Define comprehensive access control for all API endpoints, ensuring data isolation at platform, tenant, and environment levels. All requests are scoped to the appropriate access level based on authentication token type.

## Access Hierarchy

```
Platform Level (Super Admin)
    │
    ├── Full read/write access to all tenants
    ├── Platform settings management
    └── Cross-tenant operations

Tenant Level (Admin API)
    │
    ├── Full read/write access to tenant's environments
    ├── User/role management
    └── Tenant settings

Environment Level (Content API)
    │
    ├── Read: Published content only
    ├── Write: All content CRUD
    └── Scoped to single environment
```

## Token Types

### Platform Admin Token

```typescript
interface PlatformAdminToken {
  type: 'platform_admin';
  userId: string;
  permissions: PlatformPermission[];
  // Can access any tenant/environment
}

type PlatformPermission =
  | 'platform:read'
  | 'platform:write'
  | 'platform:admin';
```

### Tenant Admin Token (Session-based)

```typescript
interface TenantAdminSession {
  type: 'tenant_admin';
  userId: string;
  tenantId: string;
  role: TenantRole;  // OWNER, ADMIN, EDITOR, VIEWER
  environmentOverrides: Map<string, TenantRole>;
  // Can only access assigned tenant
}
```

### Environment API Token

```typescript
interface EnvironmentApiToken {
  type: 'environment_api';
  keyId: string;
  tenantId: string;
  environmentId: string;
  keyType: 'READ' | 'WRITE';
  // Can only access single environment
}
```

## Permission Matrix

### Content API Endpoints

| Endpoint | Read Token | Write Token | Tenant Admin | Platform Admin |
|----------|------------|-------------|--------------|----------------|
| GET /v2/pages/ | ✓ Published | ✓ All | ✓ All | ✓ All |
| POST /v2/pages/ | ✗ | ✓ | ✓ | ✓ |
| PATCH /v2/pages/:id | ✗ | ✓ | ✓ | ✓ |
| DELETE /v2/pages/:id | ✗ | ✓ | ✓ | ✓ |
| GET /v2/posts/ | ✓ Published | ✓ All | ✓ All | ✓ All |
| POST /v2/posts/ | ✗ | ✓ | ✓ | ✓ |
| GET /v2/content/:key | ✓ Published | ✓ All | ✓ All | ✓ All |
| GET /v2/feeds/rss | ✓ | ✓ | ✓ | ✓ |
| POST /v2/media/ | ✗ | ✓ | ✓ | ✓ |

### Admin API Endpoints

| Endpoint | Read Token | Write Token | Tenant Admin | Platform Admin |
|----------|------------|-------------|--------------|----------------|
| GET /api/v1/keys/ | ✗ | ✗ | ✓ Admin+ | ✓ |
| POST /api/v1/keys/ | ✗ | ✗ | ✓ Admin+ | ✓ |
| GET /api/v1/users/ | ✗ | ✗ | ✓ Admin+ | ✓ |
| POST /api/v1/users/invite | ✗ | ✗ | ✓ Admin+ | ✓ |
| GET /api/v1/tenants/ | ✗ | ✗ | ✗ | ✓ |
| POST /api/v1/tenants/ | ✗ | ✗ | ✗ | ✓ |
| GET /api/v1/audit/ | ✗ | ✗ | ✓ Owner | ✓ |
| GET /api/v1/reports/ | ✗ | ✗ | ✗ | ✓ |

## Access Control Implementation

### Middleware Chain

```typescript
// src/middleware/access-control.ts

export function createAccessControlMiddleware() {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    // 1. Extract and validate token
    const token = await extractToken(request);
    if (!token) {
      throw new UnauthorizedError('Authentication required');
    }

    // 2. Determine token type and load context
    const context = await loadAccessContext(token);
    request.accessContext = context;

    // 3. Validate access level for route
    const routeAccess = getRouteAccessRequirements(request.routeOptions);
    validateAccess(context, routeAccess);

    // 4. Apply data scoping
    request.dataScope = buildDataScope(context);
  };
}

interface AccessContext {
  tokenType: 'platform_admin' | 'tenant_admin' | 'environment_api';
  userId?: string;
  tenantId?: string;
  environmentId?: string;
  permissions: string[];
  canAccessDrafts: boolean;
  canWrite: boolean;
}

interface DataScope {
  tenantId?: string;
  environmentId?: string;
  includeDeleted: boolean;
  includeDrafts: boolean;
}
```

### Route Access Decorator

```typescript
// src/decorators/access.ts

export function requireAccess(requirements: AccessRequirements) {
  return (target: any, propertyKey: string, descriptor: PropertyDescriptor) => {
    Reflect.defineMetadata('accessRequirements', requirements, target, propertyKey);
  };
}

interface AccessRequirements {
  level: 'platform' | 'tenant' | 'environment';
  permission: 'read' | 'write' | 'admin';
  roles?: TenantRole[];  // For tenant-level, which roles allowed
}

// Usage in routes
@requireAccess({ level: 'environment', permission: 'read' })
async function listPages(request: FastifyRequest) {
  // Automatically scoped to environment from token
}

@requireAccess({ level: 'tenant', permission: 'admin', roles: ['OWNER', 'ADMIN'] })
async function manageKeys(request: FastifyRequest) {
  // Requires tenant admin session with OWNER or ADMIN role
}

@requireAccess({ level: 'platform', permission: 'admin' })
async function listAllTenants(request: FastifyRequest) {
  // Requires platform admin
}
```

### Query Scoping

```typescript
// src/lib/query-scope.ts

export function applyScopeToQuery<T>(
  query: PrismaQuery<T>,
  scope: DataScope
): PrismaQuery<T> {
  const where: any = { ...query.where };

  // Always scope to tenant if not platform admin
  if (scope.tenantId) {
    where.tenantId = scope.tenantId;
  }

  // Always scope to environment for API tokens
  if (scope.environmentId) {
    where.environmentId = scope.environmentId;
  }

  // Filter drafts unless allowed
  if (!scope.includeDrafts) {
    where.status = 'PUBLISHED';
  }

  // Filter deleted unless allowed
  if (!scope.includeDeleted) {
    where.deletedAt = null;
  }

  return { ...query, where };
}

// Usage in services
async function getPages(options: GetPagesOptions, scope: DataScope) {
  const query = applyScopeToQuery({
    where: {
      pageType: options.pageType,
    },
    orderBy: { updatedAt: 'desc' },
    take: options.limit,
  }, scope);

  return prisma.page.findMany(query);
}
```

## Data Isolation

### Environment Isolation

Content is strictly isolated by environment:

```typescript
// Every content query MUST include environment scope
const page = await prisma.page.findFirst({
  where: {
    slug: pageSlug,
    pageType: pageType,
    environmentId: scope.environmentId,  // REQUIRED
    tenantId: scope.tenantId,            // REQUIRED
    deletedAt: null,
    ...(scope.includeDrafts ? {} : { status: 'PUBLISHED' }),
  },
});
```

### Cross-Environment Operations

Only tenant admins can perform cross-environment operations:

```typescript
@requireAccess({ level: 'tenant', permission: 'write', roles: ['OWNER', 'ADMIN'] })
async function copyToEnvironment(request: FastifyRequest) {
  const { sourceEnvId, targetEnvId, contentId } = request.body;

  // Verify both environments belong to same tenant
  const [source, target] = await Promise.all([
    prisma.environment.findUnique({ where: { id: sourceEnvId } }),
    prisma.environment.findUnique({ where: { id: targetEnvId } }),
  ]);

  if (source.tenantId !== request.accessContext.tenantId ||
      target.tenantId !== request.accessContext.tenantId) {
    throw new ForbiddenError('Cannot access environments from other tenants');
  }

  // Proceed with copy
}
```

### Cross-Tenant Operations

Only platform admins can perform cross-tenant operations:

```typescript
@requireAccess({ level: 'platform', permission: 'admin' })
async function migrateContentBetweenTenants(request: FastifyRequest) {
  // Only platform admin can reach this
}
```

## Input Validation

### Request Validation

```typescript
// src/middleware/validation.ts

export function validateRequest(schema: ZodSchema) {
  return async (request: FastifyRequest) => {
    // Validate body
    if (schema.body) {
      request.body = schema.body.parse(request.body);
    }

    // Validate params
    if (schema.params) {
      request.params = schema.params.parse(request.params);
    }

    // Validate query
    if (schema.query) {
      request.query = schema.query.parse(request.query);
    }

    // Ensure no tenant/environment override in body
    if (request.body?.tenantId || request.body?.environmentId) {
      throw new BadRequestError('Cannot override tenant or environment in request body');
    }
  };
}
```

### Parameter Injection Prevention

```typescript
// Prevent attempts to access other tenants/environments via params
const pageSchema = z.object({
  params: z.object({
    pageType: z.string().regex(/^[a-z0-9_-]+$/),
    pageSlug: z.string().regex(/^[a-z0-9_-]+$/),
  }),
  query: z.object({
    // tenant_id and environment_id are NEVER accepted in query
    // They come from the token only
    locale: z.string().optional(),
    preview: z.coerce.number().min(0).max(1).optional(),
  }),
});
```

## Rate Limiting by Access Level

```typescript
const rateLimits = {
  environment_api: {
    read: { max: 1000, window: 60 },   // 1000 req/min
    write: { max: 100, window: 60 },   // 100 req/min
  },
  tenant_admin: {
    read: { max: 500, window: 60 },
    write: { max: 200, window: 60 },
  },
  platform_admin: {
    read: { max: 2000, window: 60 },
    write: { max: 500, window: 60 },
  },
};

export function getRateLimit(context: AccessContext, method: string): RateLimit {
  const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const limits = rateLimits[context.tokenType];
  return isWrite ? limits.write : limits.read;
}
```

## Security Headers

```typescript
// src/plugins/security-headers.ts

export async function securityHeadersPlugin(fastify: FastifyInstance) {
  fastify.addHook('onSend', async (request, reply) => {
    // Prevent clickjacking
    reply.header('X-Frame-Options', 'DENY');

    // XSS protection
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-XSS-Protection', '1; mode=block');

    // HSTS
    if (process.env.NODE_ENV === 'production') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    // Content Security Policy for API
    reply.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");

    // Remove server header
    reply.removeHeader('X-Powered-By');
  });
}
```

## Audit Trail

All access control decisions are logged:

```typescript
interface AccessAuditEvent {
  timestamp: Date;
  requestId: string;
  tokenType: string;
  tokenId?: string;
  userId?: string;
  tenantId?: string;
  environmentId?: string;
  endpoint: string;
  method: string;
  allowed: boolean;
  reason?: string;  // If denied
  ip: string;
  userAgent: string;
}

async function logAccessDecision(event: AccessAuditEvent) {
  // Log to audit table for denied access
  if (!event.allowed) {
    await prisma.auditLog.create({
      data: {
        action: 'access.denied',
        category: 'SECURITY',
        resourceType: 'api',
        resourceId: event.endpoint,
        metadata: event,
        actorId: event.userId,
        tenantId: event.tenantId,
      },
    });
  }

  // Always log to structured logs
  logger.info({
    message: event.allowed ? 'Access granted' : 'Access denied',
    ...event,
  });
}
```

## Error Responses

### Unauthorized (401)

```json
{
  "error": "unauthorized",
  "message": "Invalid or missing API token",
  "request_id": "req_abc123"
}
```

### Forbidden (403)

```json
{
  "error": "forbidden",
  "message": "Read token cannot perform write operations",
  "required_permission": "write",
  "token_permission": "read",
  "request_id": "req_abc123"
}
```

### Tenant Mismatch (403)

```json
{
  "error": "forbidden",
  "message": "Cannot access resources from another tenant",
  "request_id": "req_abc123"
}
```

### Environment Mismatch (403)

```json
{
  "error": "forbidden",
  "message": "API key is scoped to a different environment",
  "request_id": "req_abc123"
}
```

## Testing Access Control

```typescript
// tests/access-control.test.ts

describe('Access Control', () => {
  describe('Read Token', () => {
    it('can read published content', async () => {
      const response = await request(app)
        .get('/v2/pages/landing/')
        .set('Authorization', `Bearer ${readToken}`);

      expect(response.status).toBe(200);
    });

    it('cannot read draft content without preview flag', async () => {
      const response = await request(app)
        .get('/v2/pages/landing/draft-page')
        .set('Authorization', `Bearer ${readToken}`);

      expect(response.status).toBe(404);
    });

    it('cannot write content', async () => {
      const response = await request(app)
        .post('/v2/pages/')
        .set('Authorization', `Bearer ${readToken}`)
        .send({ page_type: 'landing', slug: 'test' });

      expect(response.status).toBe(403);
      expect(response.body.error).toBe('forbidden');
    });

    it('cannot access other environments', async () => {
      // readToken is for env_dev, try to access env_prod content
      const response = await request(app)
        .get('/v2/pages/landing/')
        .set('Authorization', `Bearer ${readToken}`)
        .set('X-Environment-Override', 'env_prod');

      // Should still only see env_dev content (override ignored)
      expect(response.body.data.every(p => p.environment_id === 'env_dev')).toBe(true);
    });
  });

  describe('Write Token', () => {
    it('can read all content including drafts', async () => {
      const response = await request(app)
        .get('/v2/pages/landing/?preview=1')
        .set('Authorization', `Bearer ${writeToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.some(p => p.status === 'draft')).toBe(true);
    });

    it('can write content', async () => {
      const response = await request(app)
        .post('/v2/pages/')
        .set('Authorization', `Bearer ${writeToken}`)
        .send({ page_type: 'landing', slug: 'test' });

      expect(response.status).toBe(202);
    });
  });

  describe('Tenant Admin', () => {
    it('can manage API keys', async () => {
      const response = await request(app)
        .get('/api/v1/keys/')
        .set('Cookie', adminSessionCookie);

      expect(response.status).toBe(200);
    });

    it('cannot access other tenants', async () => {
      const response = await request(app)
        .get('/api/v1/tenants/other-tenant-id')
        .set('Cookie', adminSessionCookie);

      expect(response.status).toBe(403);
    });
  });

  describe('Platform Admin', () => {
    it('can access all tenants', async () => {
      const response = await request(app)
        .get('/api/v1/tenants/')
        .set('Cookie', platformAdminSessionCookie);

      expect(response.status).toBe(200);
    });

    it('can access any environment', async () => {
      const response = await request(app)
        .get('/v2/pages/landing/')
        .set('Cookie', platformAdminSessionCookie)
        .set('X-Tenant-Id', 'any-tenant')
        .set('X-Environment-Id', 'any-env');

      expect(response.status).toBe(200);
    });
  });
});
```

## Deliverables

1. Access control middleware
2. Token type detection and validation
3. Route access decorators
4. Query scoping utilities
5. Parameter injection prevention
6. Rate limiting by access level
7. Security headers plugin
8. Access audit logging
9. Error response formatting
10. Comprehensive test suite

## Acceptance Criteria

- [ ] Read tokens can only read published content
- [ ] Write tokens can read/write all content in their environment
- [ ] Tokens cannot access other environments
- [ ] Tenant admins cannot access other tenants
- [ ] Platform admins can access everything
- [ ] Parameter injection is prevented
- [ ] All access denials are logged
- [ ] Rate limits applied per access level
- [ ] Security headers set on all responses
- [ ] Tests cover all access scenarios
- [ ] Clear error messages for access denials
