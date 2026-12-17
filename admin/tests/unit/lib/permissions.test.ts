import { describe, it, expect, vi } from 'vitest';
import { hasMinimumRole } from '../../../src/lib/permissions';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
    },
    tenantMember: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

describe('Permissions', () => {
  describe('hasMinimumRole', () => {
    it('returns true when user has exact required role', () => {
      expect(hasMinimumRole('VIEWER', 'VIEWER')).toBe(true);
      expect(hasMinimumRole('EDITOR', 'EDITOR')).toBe(true);
      expect(hasMinimumRole('ADMIN', 'ADMIN')).toBe(true);
      expect(hasMinimumRole('OWNER', 'OWNER')).toBe(true);
    });

    it('returns true when user has higher role than required', () => {
      // EDITOR > VIEWER
      expect(hasMinimumRole('EDITOR', 'VIEWER')).toBe(true);
      // ADMIN > VIEWER
      expect(hasMinimumRole('ADMIN', 'VIEWER')).toBe(true);
      // ADMIN > EDITOR
      expect(hasMinimumRole('ADMIN', 'EDITOR')).toBe(true);
      // OWNER > everything
      expect(hasMinimumRole('OWNER', 'VIEWER')).toBe(true);
      expect(hasMinimumRole('OWNER', 'EDITOR')).toBe(true);
      expect(hasMinimumRole('OWNER', 'ADMIN')).toBe(true);
    });

    it('returns false when user has lower role than required', () => {
      // VIEWER < everything else
      expect(hasMinimumRole('VIEWER', 'EDITOR')).toBe(false);
      expect(hasMinimumRole('VIEWER', 'ADMIN')).toBe(false);
      expect(hasMinimumRole('VIEWER', 'OWNER')).toBe(false);
      // EDITOR < ADMIN and OWNER
      expect(hasMinimumRole('EDITOR', 'ADMIN')).toBe(false);
      expect(hasMinimumRole('EDITOR', 'OWNER')).toBe(false);
      // ADMIN < OWNER
      expect(hasMinimumRole('ADMIN', 'OWNER')).toBe(false);
    });
  });
});
