import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildDataScope,
  getRateLimit,
  applyScopeToQuery,
  preventParameterInjection,
  type AccessContext,
} from '../../../src/shared/middleware/access-control.js';

describe('Access Control', () => {
  describe('buildDataScope', () => {
    it('creates scope for environment API token', () => {
      const context: AccessContext = {
        tokenType: 'environment_api',
        tenantId: 'tenant-1',
        environmentId: 'env-1',
        permissions: ['content:read'],
        canAccessDrafts: false,
        canWrite: false,
      };

      const scope = buildDataScope(context);

      expect(scope.tenantId).toBe('tenant-1');
      expect(scope.environmentId).toBe('env-1');
      expect(scope.includeDrafts).toBe(false);
      expect(scope.includeDeleted).toBe(false);
    });

    it('creates scope for write token with drafts access', () => {
      const context: AccessContext = {
        tokenType: 'environment_api',
        tenantId: 'tenant-1',
        environmentId: 'env-1',
        permissions: ['content:read', 'content:write'],
        canAccessDrafts: true,
        canWrite: true,
      };

      const scope = buildDataScope(context);

      expect(scope.includeDrafts).toBe(true);
      expect(scope.includeDeleted).toBe(false);
    });

    it('creates scope for tenant admin', () => {
      const context: AccessContext = {
        tokenType: 'tenant_admin',
        userId: 'user-1',
        tenantId: 'tenant-1',
        permissions: ['tenant:read', 'tenant:write'],
        canAccessDrafts: true,
        canWrite: true,
      };

      const scope = buildDataScope(context);

      expect(scope.tenantId).toBe('tenant-1');
      expect(scope.includeDrafts).toBe(true);
      expect(scope.includeDeleted).toBe(false);
    });

    it('creates scope for platform admin with deleted access', () => {
      const context: AccessContext = {
        tokenType: 'platform_admin',
        userId: 'admin-1',
        permissions: ['platform:read', 'platform:write', 'platform:admin'],
        canAccessDrafts: true,
        canWrite: true,
      };

      const scope = buildDataScope(context);

      expect(scope.tenantId).toBeUndefined();
      expect(scope.environmentId).toBeUndefined();
      expect(scope.includeDrafts).toBe(true);
      expect(scope.includeDeleted).toBe(true);
    });
  });

  describe('getRateLimit', () => {
    it('returns read limits for GET requests', () => {
      const context: AccessContext = {
        tokenType: 'environment_api',
        permissions: ['content:read'],
        canAccessDrafts: false,
        canWrite: false,
      };

      const limit = getRateLimit(context, 'GET');

      expect(limit.max).toBe(1000);
      expect(limit.window).toBe(60);
    });

    it('returns write limits for POST requests', () => {
      const context: AccessContext = {
        tokenType: 'environment_api',
        permissions: ['content:read', 'content:write'],
        canAccessDrafts: true,
        canWrite: true,
      };

      const limit = getRateLimit(context, 'POST');

      expect(limit.max).toBe(100);
      expect(limit.window).toBe(60);
    });

    it('returns higher limits for platform admin', () => {
      const context: AccessContext = {
        tokenType: 'platform_admin',
        userId: 'admin-1',
        permissions: ['platform:admin'],
        canAccessDrafts: true,
        canWrite: true,
      };

      const readLimit = getRateLimit(context, 'GET');
      const writeLimit = getRateLimit(context, 'DELETE');

      expect(readLimit.max).toBe(2000);
      expect(writeLimit.max).toBe(500);
    });

    it('returns tenant admin limits', () => {
      const context: AccessContext = {
        tokenType: 'tenant_admin',
        userId: 'user-1',
        tenantId: 'tenant-1',
        permissions: ['tenant:read', 'tenant:write'],
        canAccessDrafts: true,
        canWrite: true,
      };

      const readLimit = getRateLimit(context, 'GET');
      const writeLimit = getRateLimit(context, 'PUT');

      expect(readLimit.max).toBe(500);
      expect(writeLimit.max).toBe(200);
    });
  });

  describe('applyScopeToQuery', () => {
    it('adds organization scope for environment API', () => {
      const where = { pageType: 'landing' };
      const scope = {
        organizationId: 'org-1',
        includeDrafts: false,
        includeDeleted: false,
      };

      const result = applyScopeToQuery(where, scope);

      expect(result.organizationId).toBe('org-1');
      expect(result.status).toBe('published');
      expect(result.deletedAt).toBeNull();
    });

    it('allows drafts when permitted', () => {
      const where = { slug: 'test' };
      const scope = {
        organizationId: 'org-1',
        includeDrafts: true,
        includeDeleted: false,
      };

      const result = applyScopeToQuery(where, scope);

      expect(result.organizationId).toBe('org-1');
      expect(result.status).toBeUndefined();
      expect(result.deletedAt).toBeNull();
    });

    it('allows deleted for platform admin', () => {
      const where = {};
      const scope = {
        includeDrafts: true,
        includeDeleted: true,
      };

      const result = applyScopeToQuery(where, scope);

      expect(result.status).toBeUndefined();
      expect(result.deletedAt).toBeUndefined();
    });

    it('preserves existing where conditions', () => {
      const where = {
        pageType: 'landing',
        locale: 'en',
      };
      const scope = {
        organizationId: 'org-1',
        includeDrafts: false,
        includeDeleted: false,
      };

      const result = applyScopeToQuery(where, scope);

      expect(result.pageType).toBe('landing');
      expect(result.locale).toBe('en');
      expect(result.organizationId).toBe('org-1');
    });
  });

  describe('preventParameterInjection', () => {
    it('allows valid request body', () => {
      const body = {
        slug: 'test-page',
        fields: { title: 'Test' },
      };

      expect(() => preventParameterInjection(body)).not.toThrow();
    });

    it('throws on tenantId injection', () => {
      const body = {
        slug: 'test',
        tenantId: 'other-tenant',
      };

      expect(() => preventParameterInjection(body)).toThrow('Cannot override tenantId');
    });

    it('throws on tenant_id injection (snake_case)', () => {
      const body = {
        slug: 'test',
        tenant_id: 'other-tenant',
      };

      expect(() => preventParameterInjection(body)).toThrow('Cannot override tenant_id');
    });

    it('throws on environmentId injection', () => {
      const body = {
        slug: 'test',
        environmentId: 'other-env',
      };

      expect(() => preventParameterInjection(body)).toThrow('Cannot override environmentId');
    });

    it('throws on organizationId injection', () => {
      const body = {
        slug: 'test',
        organizationId: 'other-org',
      };

      expect(() => preventParameterInjection(body)).toThrow('Cannot override organizationId');
    });
  });
});

describe('Access Level Permissions', () => {
  describe('Read Token', () => {
    it('has read-only permissions', () => {
      const context: AccessContext = {
        tokenType: 'environment_api',
        tenantId: 'tenant-1',
        environmentId: 'env-1',
        permissions: ['content:read'],
        canAccessDrafts: false,
        canWrite: false,
        keyType: 'READ',
      };

      expect(context.permissions).toContain('content:read');
      expect(context.permissions).not.toContain('content:write');
      expect(context.canWrite).toBe(false);
      expect(context.canAccessDrafts).toBe(false);
    });
  });

  describe('Write Token', () => {
    it('has read and write permissions', () => {
      const context: AccessContext = {
        tokenType: 'environment_api',
        tenantId: 'tenant-1',
        environmentId: 'env-1',
        permissions: ['content:read', 'content:write'],
        canAccessDrafts: true,
        canWrite: true,
        keyType: 'WRITE',
      };

      expect(context.permissions).toContain('content:read');
      expect(context.permissions).toContain('content:write');
      expect(context.canWrite).toBe(true);
      expect(context.canAccessDrafts).toBe(true);
    });
  });

  describe('Tenant Admin', () => {
    it('has tenant-level permissions', () => {
      const context: AccessContext = {
        tokenType: 'tenant_admin',
        userId: 'user-1',
        tenantId: 'tenant-1',
        permissions: ['tenant:read', 'tenant:write'],
        canAccessDrafts: true,
        canWrite: true,
      };

      expect(context.tokenType).toBe('tenant_admin');
      expect(context.tenantId).toBe('tenant-1');
      expect(context.permissions).toContain('tenant:read');
      expect(context.permissions).toContain('tenant:write');
    });
  });

  describe('Platform Admin', () => {
    it('has all permissions', () => {
      const context: AccessContext = {
        tokenType: 'platform_admin',
        userId: 'admin-1',
        permissions: ['platform:read', 'platform:write', 'platform:admin'],
        canAccessDrafts: true,
        canWrite: true,
      };

      expect(context.tokenType).toBe('platform_admin');
      expect(context.tenantId).toBeUndefined(); // Can access all
      expect(context.environmentId).toBeUndefined(); // Can access all
      expect(context.permissions).toContain('platform:admin');
    });
  });
});

describe('Security Headers', () => {
  it('expected headers are defined', () => {
    const expectedHeaders = [
      'X-Frame-Options',
      'X-Content-Type-Options',
      'X-XSS-Protection',
      'Content-Security-Policy',
      'Referrer-Policy',
    ];

    // This is a documentation test - actual header tests are in integration tests
    expect(expectedHeaders.length).toBe(5);
  });
});
