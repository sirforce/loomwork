/**
 * Spec 035 token-level permissions — not wired into any route.
 *
 * Previously this module trusted JWT claims (including an isSuperAdmin claim) without
 * a database lookup. It is left as a no-op stub so accidental imports fail closed.
 * Prefer apiAuth / adminAuth for all live routes.
 */
import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import { ApiError } from '../errors/api-error.js';
import type { TokenType } from '../auth/token.js';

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

export interface DataScope {
  tenantId?: string | undefined;
  environmentId?: string | undefined;
  organizationId?: string | undefined;
  includeDeleted: boolean;
  includeDrafts: boolean;
}

export interface AccessRequirements {
  requireWrite?: boolean;
  requireDraftAccess?: boolean;
  requireTenantAdmin?: boolean;
  requirePlatformAdmin?: boolean;
  permissions?: string[];
}

declare module 'fastify' {
  interface FastifyRequest {
    access?: AccessContext;
  }
}

function notImplemented(): never {
  throw ApiError.forbidden('Token-level access control (spec 035) is not enabled');
}

export function accessControl(_requirements: AccessRequirements = {}): preHandlerHookHandler {
  return async (_request: FastifyRequest, _reply: FastifyReply) => {
    notImplemented();
  };
}

export const requireRead = accessControl({ requireWrite: false });
export const requireWrite = accessControl({ requireWrite: true });
export const requireTenantAdmin = accessControl({ requireTenantAdmin: true });
export const requirePlatformAdmin = accessControl({ requirePlatformAdmin: true });

export function buildDataScope(_access: AccessContext): DataScope {
  notImplemented();
}

export function applyScopeToQuery<T extends Record<string, unknown>>(
  _query: T,
  _scope: DataScope
): T {
  notImplemented();
}

export function preventParameterInjection(
  _params: Record<string, unknown>,
  _allowedParams: string[]
): Record<string, unknown> {
  notImplemented();
}

export const rateLimits = {
  read: { max: 1000, timeWindow: '1 minute' },
  write: { max: 100, timeWindow: '1 minute' },
  admin: { max: 50, timeWindow: '1 minute' },
  auth: { max: 10, timeWindow: '1 minute' },
} as const;

export function getRateLimit(operation: keyof typeof rateLimits) {
  return rateLimits[operation];
}
