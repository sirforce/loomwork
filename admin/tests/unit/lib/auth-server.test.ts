import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock next/headers
vi.mock('next/headers', () => ({
  headers: vi.fn(() => Promise.resolve(new Headers())),
}));

// Mock next/navigation
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

// Mock auth
vi.mock('../../../src/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
}));

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    session: {
      findFirst: vi.fn(),
    },
    tenantMember: {
      findUnique: vi.fn(),
    },
  },
}));

// Mock permissions
vi.mock('../../../src/lib/permissions', () => ({
  getEffectiveRole: vi.fn(),
}));

import { auth } from '../../../src/lib/auth';
import { prisma } from '../../../src/lib/db';
import { getEffectiveRole } from '../../../src/lib/permissions';

// Import after mocks
import {
  getServerSession,
  requireAuth,
  requireSuperAdmin,
  getSessionContext,
} from '../../../src/lib/auth-server';

describe('Auth Server Utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getServerSession', () => {
    it('returns session when authenticated', async () => {
      const mockSession = {
        user: { id: 'user-1', email: 'test@example.com' },
      };
      vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as never);

      const session = await getServerSession();

      expect(session).toEqual(mockSession);
    });

    it('returns null when not authenticated', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null);

      const session = await getServerSession();

      expect(session).toBeNull();
    });
  });

  describe('requireAuth', () => {
    it('returns session when authenticated', async () => {
      const mockSession = {
        user: { id: 'user-1', email: 'test@example.com' },
      };
      vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as never);

      const session = await requireAuth();

      expect(session).toEqual(mockSession);
    });

    it('redirects to login when not authenticated', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null);

      await expect(requireAuth()).rejects.toThrow('REDIRECT:/login');
    });
  });

  describe('requireSuperAdmin', () => {
    it('returns session for super admin', async () => {
      const mockSession = {
        user: { id: 'user-1', email: 'admin@example.com' },
      };
      vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        isSuperAdmin: true,
      } as never);

      const session = await requireSuperAdmin();

      expect(session).toEqual(mockSession);
    });

    it('redirects to dashboard for non-super admin', async () => {
      const mockSession = {
        user: { id: 'user-1', email: 'user@example.com' },
      };
      vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        isSuperAdmin: false,
      } as never);

      await expect(requireSuperAdmin()).rejects.toThrow('REDIRECT:/dashboard');
    });
  });

  describe('getSessionContext', () => {
    it('returns null when not authenticated', async () => {
      vi.mocked(auth.api.getSession).mockResolvedValue(null);

      const context = await getSessionContext();

      expect(context).toBeNull();
    });

    it('returns context without tenant when no active tenant', async () => {
      const mockSession = {
        user: { id: 'user-1' },
      };
      vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        name: 'Test User',
        image: null,
        isSuperAdmin: false,
      } as never);
      vi.mocked(prisma.session.findFirst).mockResolvedValue({
        tenant: null,
        environment: null,
      } as never);

      const context = await getSessionContext();

      expect(context).not.toBeNull();
      expect(context?.user.email).toBe('test@example.com');
      expect(context?.activeTenant).toBeNull();
      expect(context?.activeEnvironment).toBeNull();
    });

    it('returns full context with tenant and environment', async () => {
      const mockSession = {
        user: { id: 'user-1' },
      };
      vi.mocked(auth.api.getSession).mockResolvedValue(mockSession as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'test@example.com',
        name: 'Test User',
        image: null,
        isSuperAdmin: false,
      } as never);
      vi.mocked(prisma.session.findFirst).mockResolvedValue({
        tenant: {
          id: 'tenant-1',
          name: 'Acme Corp',
          slug: 'acme-corp',
        },
        environment: {
          id: 'env-1',
          name: 'Development',
          slug: 'development',
          type: 'DEVELOPMENT',
          color: '#22c55e',
        },
      } as never);
      vi.mocked(getEffectiveRole).mockResolvedValue('EDITOR');

      const context = await getSessionContext();

      expect(context).not.toBeNull();
      expect(context?.activeTenant?.name).toBe('Acme Corp');
      expect(context?.activeEnvironment?.name).toBe('Development');
      expect(context?.role).toBe('EDITOR');
    });
  });
});
