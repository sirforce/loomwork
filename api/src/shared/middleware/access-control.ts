import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import { prisma } from '../database/client.js';
import { ApiError } from '../errors/api-error.js';
import {
  hashToken,
  getTokenType,
  isValidTokenFormat,
  extractToken,
  type TokenType,
} from '../auth/token.js';

/**
 * Access context attached to requests
 */
export interface AccessContext {
  tokenType: 'platform_admin' | 'tenant_admin' | 'environment_api';
  userId?: string;
  tenantId?: string;
  environmentId?: string;
  permissions: string[];
  canAccessDrafts: boolean;
  canWrite: boolean;
  keyId?: string;
  keyType?: TokenType;
}

/**
 * Data scope for queries
 */
export interface DataScope {
  tenantId?: string | undefined;
  environmentId?: string | undefined;
  organizationId?: string | undefined;
  includeDeleted: boolean;
  includeDrafts: boolean;
}

/**
 * Access requirements for routes
 */
export interface AccessRequirements {
  level: 'platform' | 'tenant' | 'environment';
  permission: 'read' | 'write' | 'admin';
  roles?: string[]; // For tenant-level, which roles are allowed
}

/**
 * Rate limits by access level
 */
export const rateLimits = {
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

/**
 * Load access context from token
 */
async function loadAccessContext(
  token: string,
  request: FastifyRequest
): Promise<AccessContext> {
  // Check for JWT session (tenant/platform admin)
  if (token.startsWith('ey')) {
    try {
      const decoded = await request.jwtVerify<{
        sub: string;
        isSuperAdmin?: boolean;
        tenantId?: string;
        role?: string;
      }>();

      if (decoded.isSuperAdmin) {
        return {
          tokenType: 'platform_admin',
          userId: decoded.sub,
          permissions: ['platform:read', 'platform:write', 'platform:admin'],
          canAccessDrafts: true,
          canWrite: true,
        };
      }

      if (decoded.tenantId) {
        return {
          tokenType: 'tenant_admin',
          userId: decoded.sub,
          tenantId: decoded.tenantId,
          permissions: ['tenant:read', 'tenant:write'],
          canAccessDrafts: true,
          canWrite: true,
        };
      }
    } catch {
      throw ApiError.unauthorized('Invalid session token');
    }
  }

  // Check for API token
  if (!isValidTokenFormat(token)) {
    throw ApiError.unauthorized('Invalid token format');
  }

  const tokenType = getTokenType(token);
  if (!tokenType) {
    throw ApiError.unauthorized('Invalid token format');
  }

  const hashedToken = hashToken(token);
  const apiToken = await prisma.apiToken.findUnique({
    where: { token: hashedToken },
    include: { organization: true },
  });

  if (!apiToken) {
    throw ApiError.unauthorized('Invalid or expired token');
  }

  if (apiToken.expiresAt && apiToken.expiresAt < new Date()) {
    throw ApiError.unauthorized('Token has expired');
  }

  // Update usage stats (fire and forget)
  prisma.apiToken.update({
    where: { id: apiToken.id },
    data: { lastUsedAt: new Date() },
  }).catch(() => {});

  return {
    tokenType: 'environment_api',
    tenantId: apiToken.organizationId,
    environmentId: apiToken.organizationId, // In current schema, org = env
    permissions: tokenType === 'WRITE'
      ? ['content:read', 'content:write']
      : ['content:read'],
    canAccessDrafts: tokenType === 'WRITE',
    canWrite: tokenType === 'WRITE',
    keyId: apiToken.id,
    keyType: tokenType,
  };
}

/**
 * Build data scope from access context
 */
export function buildDataScope(context: AccessContext): DataScope {
  return {
    tenantId: context.tenantId,
    environmentId: context.environmentId,
    organizationId: context.tenantId,
    includeDeleted: context.tokenType === 'platform_admin',
    includeDrafts: context.canAccessDrafts,
  };
}

/**
 * Get rate limit based on access context
 */
export function getRateLimit(
  context: AccessContext,
  method: string
): { max: number; window: number } {
  const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  const limits = rateLimits[context.tokenType];
  return isWrite ? limits.write : limits.read;
}

/**
 * Validate access against requirements
 */
function validateAccess(context: AccessContext, requirements: AccessRequirements): void {
  switch (requirements.level) {
    case 'platform':
      if (context.tokenType !== 'platform_admin') {
        throw ApiError.forbidden('Platform administrator access required');
      }
      break;

    case 'tenant':
      if (context.tokenType === 'environment_api') {
        throw ApiError.forbidden('Tenant administrator access required');
      }
      if (context.tokenType !== 'platform_admin' && !context.tenantId) {
        throw ApiError.forbidden('Tenant access required');
      }
      break;

    case 'environment':
      // All authenticated users can access at environment level
      // but scoped to their permissions
      break;
  }

  // Check write permission
  if (requirements.permission === 'write' && !context.canWrite) {
    throw ApiError.forbidden('Write access required for this operation');
  }

  // Check admin permission
  if (requirements.permission === 'admin') {
    if (context.tokenType === 'environment_api') {
      throw ApiError.forbidden('Admin access required');
    }
  }
}

/**
 * Access control middleware factory
 */
export function accessControl(requirements: AccessRequirements): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    // Extract token
    const authHeader = request.headers.authorization;
    const queryToken = (request.query as Record<string, unknown>).auth_token as
      | string
      | undefined;

    const token = extractToken(authHeader, queryToken);

    if (!token) {
      throw ApiError.unauthorized('Authentication required');
    }

    // Load access context
    const context = await loadAccessContext(token, request);

    // Validate access
    validateAccess(context, requirements);

    // Attach to request
    request.accessContext = context;
    request.dataScope = buildDataScope(context);
  };
}

/**
 * Simple read access - any valid token
 */
export const requireRead = accessControl({
  level: 'environment',
  permission: 'read',
});

/**
 * Write access - requires write token
 */
export const requireWrite = accessControl({
  level: 'environment',
  permission: 'write',
});

/**
 * Tenant admin access
 */
export const requireTenantAdmin = accessControl({
  level: 'tenant',
  permission: 'admin',
});

/**
 * Platform admin access
 */
export const requirePlatformAdmin = accessControl({
  level: 'platform',
  permission: 'admin',
});

/**
 * Apply data scope to query
 */
export function applyScopeToQuery<T extends Record<string, unknown>>(
  where: T,
  scope: DataScope
): T {
  const scoped = { ...where };

  // Always scope to organization if not platform admin
  if (scope.organizationId) {
    (scoped as Record<string, unknown>).organizationId = scope.organizationId;
  }

  // Filter drafts unless allowed
  if (!scope.includeDrafts) {
    (scoped as Record<string, unknown>).status = 'published';
  }

  // Filter deleted unless allowed
  if (!scope.includeDeleted) {
    (scoped as Record<string, unknown>).deletedAt = null;
  }

  return scoped;
}

/**
 * Validate request body doesn't contain tenant/environment overrides
 */
export function preventParameterInjection(body: Record<string, unknown>): void {
  const forbidden = ['tenantId', 'tenant_id', 'environmentId', 'environment_id', 'organizationId', 'organization_id'];

  for (const key of forbidden) {
    if (key in body) {
      throw ApiError.badRequest(`Cannot override ${key} in request body`);
    }
  }
}

// Augment FastifyRequest type
declare module 'fastify' {
  interface FastifyRequest {
    accessContext?: AccessContext;
    dataScope?: DataScope;
  }
}
