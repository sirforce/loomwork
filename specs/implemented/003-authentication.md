# 003 - Authentication System

## Dependencies
- 001-project-setup-architecture
- 002-database-schema

## Overview
Implement dual authentication: API tokens for content delivery (read/write API) and JWT for the admin dashboard. It also adds a management interface.

## Authentication Types

### 1. API Tokens (Content Delivery)

Two token types matching the spec:

| Type | Purpose | Security Level |
|------|---------|----------------|
| READ | Public content delivery | Can be exposed in client-side code |
| WRITE | Content management API | Must be kept secret (server-side only) |

#### Token Format
```
cms_read_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
cms_write_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

- Prefix indicates token type for quick validation
- 32-character random suffix (cryptographically secure)
- Stored as SHA-256 hash in database

#### Token Authentication Flow
```
1. Extract token from request:
   - Header: Authorization: Bearer <token>
   - Query param: ?auth_token=<token> (read only)

2. Hash the token and lookup in database

3. Verify:
   - Token exists and not expired
   - Organization is active
   - Token type matches operation (read vs write)

4. Attach organization context to request
```

### 2. JWT (Admin Dashboard)

For the admin UI that manages content, users, and settings.

#### JWT Payload
```typescript
interface JwtPayload {
  sub: string;        // User ID
  org: string;        // Organization ID
  role: UserRole;     // OWNER | ADMIN | EDITOR | VIEWER
  iat: number;        // Issued at
  exp: number;        // Expiration
}
```

#### JWT Flow
```
1. User logs in with email/password
2. Verify credentials against bcrypt hash
3. Issue JWT (7 day expiry by default)
4. Client stores token (httpOnly cookie or localStorage)
5. Subsequent requests include Authorization: Bearer <jwt>
```

## API Endpoints

### Token Management (Admin)

```
POST   /v2/admin/tokens           Create API token
GET    /v2/admin/tokens           List organization tokens
DELETE /v2/admin/tokens/:id       Revoke token
```

### User Authentication (Admin)

```
POST   /v2/admin/auth/login       Login, returns JWT
POST   /v2/admin/auth/logout      Invalidate token (optional blacklist)
POST   /v2/admin/auth/refresh     Refresh JWT
GET    /v2/admin/auth/me          Get current user
POST   /v2/admin/auth/password    Change password
```

### Organization Management (Admin)

```
POST   /v2/admin/register         Create organization + owner user
GET    /v2/admin/organization     Get organization details
PATCH  /v2/admin/organization     Update organization settings
```

## Middleware Implementation

### API Token Middleware

```typescript
// src/shared/middleware/apiAuth.ts

export const apiAuth = (requiredType?: 'READ' | 'WRITE') => {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    // 1. Extract token
    const token = extractToken(request);
    if (!token) {
      throw new UnauthorizedError('Missing authentication token');
    }

    // 2. Validate format
    const tokenType = getTokenType(token);
    if (requiredType && tokenType !== requiredType) {
      throw new ForbiddenError('Invalid token type for this operation');
    }

    // 3. Lookup and verify
    const hashedToken = hashToken(token);
    const apiToken = await prisma.apiToken.findUnique({
      where: { token: hashedToken },
      include: { organization: true },
    });

    if (!apiToken || isExpired(apiToken)) {
      throw new UnauthorizedError('Invalid or expired token');
    }

    // 4. Attach context
    request.organization = apiToken.organization;
    request.tokenType = apiToken.type;

    // 5. Update last used
    await prisma.apiToken.update({
      where: { id: apiToken.id },
      data: { lastUsedAt: new Date() },
    });
  };
};
```

### JWT Middleware

```typescript
// src/shared/middleware/jwtAuth.ts

export const jwtAuth = (allowedRoles?: UserRole[]) => {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const token = extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedError('Missing JWT token');
    }

    try {
      const payload = verifyJwt(token);

      // Check role if specified
      if (allowedRoles && !allowedRoles.includes(payload.role)) {
        throw new ForbiddenError('Insufficient permissions');
      }

      // Attach user context
      request.user = {
        id: payload.sub,
        organizationId: payload.org,
        role: payload.role,
      };
    } catch (error) {
      throw new UnauthorizedError('Invalid or expired JWT');
    }
  };
};
```

## Security Measures

### Password Requirements
- Minimum 12 characters
- Hashed with bcrypt (cost factor 12)
- No password reuse (last 5)

### Token Security
- API tokens hashed with SHA-256 before storage
- Write tokens require HTTPS
- Rate limiting on token creation

### JWT Security
- Short-lived access tokens (15 min for admin)
- Refresh token rotation
- Secure cookie options when using cookies

### Rate Limiting
```typescript
// Per token/IP rate limits
const rateLimits = {
  read: { max: 1000, window: '1 minute' },
  write: { max: 100, window: '1 minute' },
  login: { max: 5, window: '15 minutes' },
};
```

## Request Context Types

```typescript
// src/shared/types/request.ts

declare module 'fastify' {
  interface FastifyRequest {
    // API token auth
    organization?: Organization;
    tokenType?: 'READ' | 'WRITE';

    // JWT auth
    user?: {
      id: string;
      organizationId: string;
      role: UserRole;
    };
  }
}
```

## Error Responses

```typescript
// 401 Unauthorized
{
  "status": 401,
  "code": "UNAUTHORIZED",
  "message": "Authentication required"
}

// 403 Forbidden
{
  "status": 403,
  "code": "FORBIDDEN",
  "message": "Write token required for this operation"
}
```

## Deliverables

1. Token generation and hashing utilities
2. API token middleware
3. JWT middleware with role checking
4. Auth routes (login, register, token management)
5. Password hashing and validation
6. Rate limiting configuration
7. Test suite for auth flows

## Acceptance Criteria

- [ ] Read token authenticates GET requests
- [ ] Write token required for POST/PATCH/DELETE
- [ ] Query param `auth_token` works for read operations
- [ ] JWT login returns valid token
- [ ] JWT refresh extends session
- [ ] Role-based access control works
- [ ] Invalid tokens return 401
- [ ] Wrong token type returns 403
- [ ] Rate limiting prevents abuse
- [ ] Tokens can be revoked immediately
