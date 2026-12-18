import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
});

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    tenantMember: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    invite: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    environment: {
      findMany: vi.fn(),
    },
    session: {
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

// Email goes through the email module (never the network in tests)
const sendEmail = vi.fn();
vi.mock('../../../src/lib/email/send', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));

vi.mock('../../../src/lib/permissions', async (importOriginal) => ({
  ...(await importOriginal() as object),
}));

import { prisma } from '../../../src/lib/db';
import {
  listMembers,
  listInvites,
  inviteMember,
  cancelInvite,
  resendInvite,
  getInviteByToken,
  acceptInvite,
  updateMember,
  removeMember,
  transferOwnership,
} from '../../../src/lib/team';

const owner = (userId = 'user-1') => ({ userId, role: 'OWNER' as const, isSuperAdmin: false });
const admin = (userId = 'user-1') => ({ userId, role: 'ADMIN' as const, isSuperAdmin: false });

describe('Team Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sendEmail.mockResolvedValue({ status: 'sent', id: 'em_1' });
    vi.stubEnv('BETTER_AUTH_URL', 'https://cms.example.com');
    vi.mocked(prisma.environment.findMany).mockResolvedValue([]);
    vi.mocked(prisma.session.updateMany).mockResolvedValue({ count: 0 } as never);
  });

  describe('listMembers', () => {
    it('returns all members for a tenant', async () => {
      const mockMembers = [
        {
          id: 'member-1',
          role: 'OWNER',
          user: { id: 'user-1', email: 'owner@test.com', name: 'Owner', image: null },
          environmentAccess: [],
        },
        {
          id: 'member-2',
          role: 'EDITOR',
          user: { id: 'user-2', email: 'editor@test.com', name: 'Editor', image: null },
          environmentAccess: [{ environmentId: 'env-1', role: 'VIEWER' }],
        },
      ];

      vi.mocked(prisma.tenantMember.findMany).mockResolvedValue(mockMembers as never);

      const result = await listMembers('tenant-1');

      expect(result).toEqual(mockMembers);
      expect(prisma.tenantMember.findMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        include: {
          user: {
            select: { id: true, email: true, name: true, image: true },
          },
          environmentAccess: {
            select: { environmentId: true, role: true },
          },
        },
        orderBy: { createdAt: 'asc' },
      });
    });
  });

  describe('listInvites', () => {
    it('returns pending invites for a tenant', async () => {
      const mockInvites = [
        {
          id: 'invite-1',
          email: 'new@test.com',
          role: 'EDITOR',
          sender: { name: 'Owner', email: 'owner@test.com' },
          environmentAccess: [],
        },
      ];

      vi.mocked(prisma.invite.findMany).mockResolvedValue(mockInvites as never);

      const result = await listInvites('tenant-1');

      expect(result).toEqual(mockInvites);
      expect(prisma.invite.findMany).toHaveBeenCalled();
    });

    it('never returns invite tokens (any member can list invites)', async () => {
      vi.mocked(prisma.invite.findMany).mockResolvedValue([
        { id: 'invite-1', email: 'new@test.com', role: 'EDITOR', token: 'secret-token', environmentAccess: [] },
      ] as never);

      const result = await listInvites('tenant-1');

      expect(result[0]).not.toHaveProperty('token');
      expect(JSON.stringify(result)).not.toContain('secret-token');
    });
  });

  describe('inviteMember', () => {
    it('creates an invite for a new email', async () => {
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.create).mockResolvedValue({
        id: 'invite-1',
        email: 'new@test.com',
        role: 'EDITOR',
        token: 'secure-token',
        tenant: { name: 'Test Tenant' },
        sender: { name: 'Owner', email: 'owner@test.com' },
        environmentAccess: [],
      } as never);

      const result = await inviteMember('tenant-1', owner(), {
        email: 'new@test.com',
        role: 'EDITOR',
      });

      expect(result.email).toBe('new@test.com');
      expect(prisma.invite.create).toHaveBeenCalled();
    });

    it('emails the invitation with the accept link, tenant, inviter and role', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.create).mockResolvedValue({
        id: 'invite-1',
        email: 'new@test.com',
        role: 'EDITOR',
        token: 'secure-token',
        tenantId: 'tenant-1',
        expiresAt: new Date('2026-12-24T12:00:00Z'),
        tenant: { name: 'Test Tenant' },
        sender: { name: 'Owner', email: 'owner@test.com' },
        environmentAccess: [],
      } as never);

      const result = await inviteMember('tenant-1', owner(), { email: 'new@test.com', role: 'EDITOR' });

      expect(sendEmail).toHaveBeenCalledTimes(1);
      const msg = sendEmail.mock.calls[0][0];
      expect(msg).toMatchObject({ kind: 'invitation', to: 'new@test.com', tenantId: 'tenant-1' });
      expect(msg.text).toContain('https://cms.example.com/invite/secure-token');
      expect(msg.text).toContain('Test Tenant');
      expect(msg.text).toContain('Owner');
      expect(msg.text).toContain('Editor');
      expect(result.emailDelivery).toBe('sent');
      expect(JSON.stringify(log.mock.calls)).not.toContain('secure-token');
      log.mockRestore();
    });

    it('still creates the invite when the email fails, and says so', async () => {
      sendEmail.mockResolvedValue({ status: 'failed' });
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.create).mockResolvedValue({
        id: 'invite-1', email: 'new@test.com', role: 'VIEWER', token: 't', tenantId: 'tenant-1',
        expiresAt: new Date(), tenant: { name: 'T' }, sender: { name: null, email: 'o@test.com' }, environmentAccess: [],
      } as never);

      const result = await inviteMember('tenant-1', owner(), { email: 'new@test.com', role: 'VIEWER' });
      expect(result.id).toBe('invite-1');
      expect(result.emailDelivery).toBe('failed');
    });

    it('throws if user is already a member', async () => {
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue({
        id: 'member-1',
      } as never);

      await expect(
        inviteMember('tenant-1', owner(), {
          email: 'existing@test.com',
          role: 'EDITOR',
        })
      ).rejects.toThrow('User is already a member of this tenant');
    });

    it('throws if invite is already pending', async () => {
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.findFirst).mockResolvedValue({
        id: 'invite-1',
      } as never);

      await expect(
        inviteMember('tenant-1', owner(), {
          email: 'pending@test.com',
          role: 'EDITOR',
        })
      ).rejects.toThrow('An invite is already pending for this email');
    });
  });

  describe('cancelInvite', () => {
    it('deletes a pending invite', async () => {
      vi.mocked(prisma.invite.findFirst).mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        acceptedAt: null,
      } as never);
      vi.mocked(prisma.invite.delete).mockResolvedValue({} as never);

      await cancelInvite('tenant-1', 'invite-1');

      expect(prisma.invite.delete).toHaveBeenCalledWith({
        where: { id: 'invite-1' },
      });
    });

    it('throws if invite not found', async () => {
      vi.mocked(prisma.invite.findFirst).mockResolvedValue(null);

      await expect(cancelInvite('tenant-1', 'invite-1')).rejects.toThrow(
        'Invite not found'
      );
    });
  });

  describe('resendInvite', () => {
    it('updates invite with new expiry and token', async () => {
      vi.mocked(prisma.invite.findFirst).mockResolvedValue({
        id: 'invite-1',
        tenantId: 'tenant-1',
        acceptedAt: null,
      } as never);
      vi.mocked(prisma.invite.update).mockResolvedValue({
        id: 'invite-1',
        email: 'test@test.com',
        tenant: { name: 'Test' },
        sender: { name: 'Owner', email: 'owner@test.com' },
      } as never);

      const result = await resendInvite('tenant-1', 'invite-1');

      expect(result.email).toBe('test@test.com');
      expect(prisma.invite.update).toHaveBeenCalled();
    });

    it('emails the new link', async () => {
      vi.mocked(prisma.invite.findFirst).mockResolvedValue({ id: 'invite-1', tenantId: 'tenant-1', acceptedAt: null } as never);
      vi.mocked(prisma.invite.update).mockResolvedValue({
        id: 'invite-1', email: 'test@test.com', role: 'ADMIN', token: 'fresh-token', tenantId: 'tenant-1',
        expiresAt: new Date(), tenant: { name: 'Test' }, sender: { name: 'Owner', email: 'owner@test.com' },
      } as never);

      const result = await resendInvite('tenant-1', 'invite-1');
      expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ kind: 'invitation', to: 'test@test.com' }));
      expect(sendEmail.mock.calls[0][0].text).toContain('https://cms.example.com/invite/fresh-token');
      expect(result.emailDelivery).toBe('sent');
    });
  });

  describe('getInviteByToken', () => {
    it('returns invite with tenant and sender info', async () => {
      const mockInvite = {
        id: 'invite-1',
        token: 'token-123',
        tenant: { name: 'Test Tenant' },
        sender: { name: 'Owner', email: 'owner@test.com' },
        environmentAccess: [],
      };

      vi.mocked(prisma.invite.findUnique).mockResolvedValue(mockInvite as never);

      const result = await getInviteByToken('token-123');

      expect(result).toEqual(mockInvite);
    });

    it('returns null for invalid token', async () => {
      vi.mocked(prisma.invite.findUnique).mockResolvedValue(null);

      const result = await getInviteByToken('invalid-token');

      expect(result).toBeNull();
    });
  });

  describe('acceptInvite', () => {
    it('creates membership and marks invite as accepted', async () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      vi.mocked(prisma.invite.findUnique).mockResolvedValue({
        id: 'invite-1',
        email: 'new@test.com',
        tenantId: 'tenant-1',
        role: 'EDITOR',
        expiresAt: futureDate,
        acceptedAt: null,
        environmentAccess: [],
      } as never);

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'new@test.com',
        emailVerified: false,
      } as never);

      const mockMember = { id: 'member-1', role: 'EDITOR' };
      const userUpdate = vi.fn().mockResolvedValue({});
      vi.mocked(prisma.$transaction).mockImplementation(async (callback) => {
        if (typeof callback === 'function') {
          return callback({
            tenantMember: { create: vi.fn().mockResolvedValue(mockMember) },
            invite: { update: vi.fn().mockResolvedValue({}) },
            user: { update: userUpdate },
          } as never);
        }
        return mockMember;
      });

      const result = await acceptInvite('token-123', 'user-1');

      expect(result).toEqual(mockMember);
    });

    it('throws if invite not found', async () => {
      vi.mocked(prisma.invite.findUnique).mockResolvedValue(null);

      await expect(acceptInvite('invalid-token', 'user-1')).rejects.toThrow(
        'Invite not found'
      );
    });

    it('throws if invite has expired', async () => {
      const pastDate = new Date(Date.now() - 1000);

      vi.mocked(prisma.invite.findUnique).mockResolvedValue({
        id: 'invite-1',
        expiresAt: pastDate,
        acceptedAt: null,
        environmentAccess: [],
      } as never);

      await expect(acceptInvite('token-123', 'user-1')).rejects.toThrow(
        'Invite has expired'
      );
    });

    it('throws if invite already accepted', async () => {
      const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      vi.mocked(prisma.invite.findUnique).mockResolvedValue({
        id: 'invite-1',
        expiresAt: futureDate,
        acceptedAt: new Date(),
        environmentAccess: [],
      } as never);

      await expect(acceptInvite('token-123', 'user-1')).rejects.toThrow(
        'Invite has already been accepted'
      );
    });

    it('throws if email does not match', async () => {
      const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

      vi.mocked(prisma.invite.findUnique).mockResolvedValue({
        id: 'invite-1',
        email: 'invited@test.com',
        expiresAt: futureDate,
        acceptedAt: null,
        environmentAccess: [],
      } as never);

      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1',
        email: 'different@test.com',
      } as never);

      await expect(acceptInvite('token-123', 'user-1')).rejects.toThrow(
        'Email does not match invite'
      );
    });
  });

  describe('updateMember', () => {
    it('updates member role and environment access', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1',
        tenantId: 'tenant-1',
        userId: 'user-2',
        role: 'EDITOR',
      } as never);

      vi.mocked(prisma.tenantMember.update).mockResolvedValue({
        id: 'member-1',
        role: 'ADMIN',
        user: { id: 'user-2', email: 'user@test.com', name: 'User', image: null },
        environmentAccess: [],
      } as never);

      const result = await updateMember('tenant-1', 'member-1', { role: 'ADMIN' }, owner());

      expect(result.role).toBe('ADMIN');
    });

    it('throws if member not found', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue(null);

      await expect(
        updateMember('tenant-1', 'member-1', { role: 'ADMIN' }, owner())
      ).rejects.toThrow('Member not found');
    });

    it('lets an Owner demote another Owner', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1',
        tenantId: 'tenant-1',
        userId: 'user-2',
        role: 'OWNER',
      } as never);
      vi.mocked(prisma.tenantMember.update).mockResolvedValue({
        id: 'member-1',
        role: 'ADMIN',
        user: { id: 'user-2', email: 'o@test.com', name: 'O', image: null },
        environmentAccess: [],
      } as never);

      const result = await updateMember('tenant-1', 'member-1', { role: 'ADMIN' }, owner());
      expect(result.role).toBe('ADMIN');
    });

    it('throws when trying to demote the only owner (owner check first)', async () => {
      // Note: The code checks if role is OWNER and being changed first,
      // before checking if it's the only owner. So this test verifies
      // that owner role cannot be changed at all.
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1',
        tenantId: 'tenant-1',
        userId: 'user-1',
        role: 'OWNER',
      } as never);
      vi.mocked(prisma.tenantMember.count).mockResolvedValue(1);

      await expect(
        updateMember('tenant-1', 'member-1', { role: 'ADMIN' }, owner())
      ).rejects.toThrow('Cannot demote the only owner');
    });
  });

  describe('role rank', () => {
    it('refuses an Admin inviting or promoting someone to Owner or Admin', async () => {
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.findFirst).mockResolvedValue(null);
      await expect(inviteMember('tenant-1', admin(), { email: 'x@test.com', role: 'OWNER' })).rejects.toThrow(/Only owners/);
      await expect(inviteMember('tenant-1', admin(), { email: 'x@test.com', role: 'ADMIN' })).rejects.toThrow(/Cannot grant/);

      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1', tenantId: 'tenant-1', userId: 'user-2', role: 'EDITOR',
      } as never);
      await expect(updateMember('tenant-1', 'member-1', { role: 'ADMIN' }, admin())).rejects.toThrow(/Cannot grant/);
      await expect(updateMember('tenant-1', 'member-1', { role: 'OWNER' }, admin())).rejects.toThrow(/Only owners/);
    });

    it('refuses an Admin changing an Owner or another Admin', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1', tenantId: 'tenant-1', userId: 'user-2', role: 'OWNER',
      } as never);
      await expect(updateMember('tenant-1', 'member-1', { role: 'EDITOR' }, admin())).rejects.toThrow(/Only owners/);
      await expect(removeMember('tenant-1', 'member-1', admin())).rejects.toThrow(/Cannot remove tenant owner/);

      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-2', tenantId: 'tenant-1', userId: 'user-3', role: 'ADMIN',
      } as never);
      await expect(updateMember('tenant-1', 'member-2', { role: 'EDITOR' }, admin())).rejects.toThrow(/Cannot change/);
      await expect(removeMember('tenant-1', 'member-2', admin())).rejects.toThrow(/Cannot remove a member/);
    });

    it('normalises invite emails and accepts a mixed-case match', async () => {
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.invite.create).mockResolvedValue({
        id: 'invite-1', email: 'new@test.com', role: 'EDITOR', token: 't', tenantId: 'tenant-1',
        expiresAt: new Date(), tenant: { name: 'Acme' }, sender: { name: 'Ada', email: 'ada@test.com' },
        environmentAccess: [],
      } as never);
      await inviteMember('tenant-1', owner(), { email: '  New@Test.COM ', role: 'EDITOR' });
      expect(vi.mocked(prisma.invite.create).mock.calls[0][0].data.email).toBe('new@test.com');

      const futureDate = new Date(Date.now() + 86400000);
      vi.mocked(prisma.invite.findUnique).mockResolvedValue({
        id: 'invite-1', email: 'new@test.com', tenantId: 'tenant-1', role: 'EDITOR',
        expiresAt: futureDate, acceptedAt: null, environmentAccess: [],
      } as never);
      vi.mocked(prisma.user.findUnique).mockResolvedValue({
        id: 'user-1', email: 'New@Test.com', emailVerified: true,
      } as never);
      const mockMember = { id: 'member-1', role: 'EDITOR' };
      vi.mocked(prisma.$transaction).mockImplementation(async (callback) => {
        if (typeof callback === 'function') {
          return callback({
            tenantMember: { create: vi.fn().mockResolvedValue(mockMember) },
            invite: { update: vi.fn().mockResolvedValue({}) },
            user: { update: vi.fn() },
          } as never);
        }
        return mockMember;
      });
      await expect(acceptInvite('token', 'user-1')).resolves.toEqual(mockMember);
    });

    it('clears the removed member\'s active tenant selection', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1', tenantId: 'tenant-1', userId: 'user-2', role: 'EDITOR',
      } as never);
      vi.mocked(prisma.tenantMember.delete).mockResolvedValue({} as never);
      await removeMember('tenant-1', 'member-1', owner());
      expect(prisma.session.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-2', activeTenantId: 'tenant-1' },
        data: { activeTenantId: null, activeEnvironmentId: null },
      });
    });
  });

  describe('removeMember', () => {
    it('deletes a member', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1',
        tenantId: 'tenant-1',
        userId: 'user-2',
        role: 'EDITOR',
      } as never);
      vi.mocked(prisma.tenantMember.delete).mockResolvedValue({} as never);

      await removeMember('tenant-1', 'member-1', owner());

      expect(prisma.tenantMember.delete).toHaveBeenCalledWith({
        where: { id: 'member-1' },
      });
    });

    it('throws if member not found', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue(null);

      await expect(
        removeMember('tenant-1', 'member-1', owner())
      ).rejects.toThrow('Member not found');
    });

    it('throws when trying to remove owner', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1',
        tenantId: 'tenant-1',
        role: 'OWNER',
      } as never);

      await expect(
        removeMember('tenant-1', 'member-1', owner())
      ).rejects.toThrow('Cannot remove tenant owner');
    });

    it('throws when trying to remove yourself', async () => {
      vi.mocked(prisma.tenantMember.findUnique).mockResolvedValue({
        id: 'member-1',
        tenantId: 'tenant-1',
        userId: 'user-1',
        role: 'EDITOR',
      } as never);

      await expect(
        removeMember('tenant-1', 'member-1', owner())
      ).rejects.toThrow('Cannot remove yourself');
    });
  });

  describe('transferOwnership', () => {
    it('transfers ownership to another member', async () => {
      vi.mocked(prisma.tenantMember.findFirst)
        .mockResolvedValueOnce({
          id: 'member-1',
          tenantId: 'tenant-1',
          userId: 'user-1',
          role: 'OWNER',
        } as never)
        .mockResolvedValueOnce({
          id: 'member-2',
          tenantId: 'tenant-1',
          userId: 'user-2',
          role: 'ADMIN',
        } as never);

      vi.mocked(prisma.$transaction).mockResolvedValue([{}, {}]);

      await transferOwnership('tenant-1', 'user-2', 'user-1');

      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('throws if current user is not owner', async () => {
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);

      await expect(
        transferOwnership('tenant-1', 'user-2', 'user-1')
      ).rejects.toThrow('Only the owner can transfer ownership');
    });

    it('throws if new owner is not a member', async () => {
      vi.mocked(prisma.tenantMember.findFirst)
        .mockResolvedValueOnce({
          id: 'member-1',
          tenantId: 'tenant-1',
          userId: 'user-1',
          role: 'OWNER',
        } as never)
        .mockResolvedValueOnce(null);

      await expect(
        transferOwnership('tenant-1', 'user-2', 'user-1')
      ).rejects.toThrow('New owner must be a member of the tenant');
    });
  });
});
