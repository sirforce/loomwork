import { randomBytes } from 'crypto';
import { prisma } from './db';
import type { TenantRole } from '@prisma/client';
import { sendEmail } from './email/send';
import { appUrl } from './email/config';
import { invitationEmail } from './email/templates';

/** What happened to the invitation email: sent, logged (development), not_configured or failed */
export type InviteEmailDelivery = 'sent' | 'logged' | 'not_configured' | 'failed';

export interface InviteMemberInput {
  email: string;
  role: TenantRole;
  environmentAccess?: {
    environmentId: string;
    role: TenantRole;
  }[];
}

export interface UpdateMemberInput {
  role?: TenantRole;
  environmentAccess?: {
    environmentId: string;
    role: TenantRole;
  }[];
}

/**
 * Generate a secure token for invites
 */
function generateSecureToken(length: number = 32): string {
  return randomBytes(length).toString('base64url');
}

/**
 * Add days to a date
 */
function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

interface InviteForEmail {
  email: string;
  role: string;
  token: string;
  tenantId: string;
  expiresAt: Date;
  tenant: { name: string };
  sender: { name: string | null; email: string };
}

/** The accept link in invitation emails */
export function inviteUrl(token: string): string {
  return `${appUrl()}/invite/${encodeURIComponent(token)}`;
}

/** Email an invitation; never throws (the invite exists either way). */
async function sendInvitationEmail(invite: InviteForEmail): Promise<InviteEmailDelivery> {
  try {
    return (await sendEmail(invitationMessage(invite))).status;
  } catch (error) {
    console.error('[Team] Could not build the invitation email:', error instanceof Error ? error.message : error);
    return 'failed';
  }
}

function invitationMessage(invite: InviteForEmail) {
  return {
    kind: 'invitation',
    to: invite.email,
    tenantId: invite.tenantId,
    ...invitationEmail({
      url: inviteUrl(invite.token),
      tenantName: invite.tenant.name,
      inviterName: invite.sender.name,
      inviterEmail: invite.sender.email,
      role: invite.role,
      expiresAt: invite.expiresAt,
    }),
  } as const;
}

/**
 * List all members of a tenant
 */
export async function listMembers(tenantId: string) {
  const members = await prisma.tenantMember.findMany({
    where: { tenantId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
        },
      },
      environmentAccess: {
        select: {
          environmentId: true,
          role: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  return members;
}

/**
 * List pending invites for a tenant
 */
export async function listInvites(tenantId: string) {
  const invites = await prisma.invite.findMany({
    where: {
      tenantId,
      acceptedAt: null,
      expiresAt: { gt: new Date() },
    },
    include: {
      sender: {
        select: {
          name: true,
          email: true,
        },
      },
      environmentAccess: true,
    },
    orderBy: { createdAt: 'desc' },
  });

  // The token is the invite's password: anyone holding it can join the tenant. Every member can list pending
  // invites, so the list never carries tokens; the link is only shown to the person who sends the invite.
  return invites.map(({ token: _token, ...invite }) => invite);
}

/**
 * Send an invite to a new team member
 */
export async function inviteMember(
  tenantId: string,
  inviterId: string,
  data: InviteMemberInput
) {
  // Check if user already a member
  const existingMember = await prisma.tenantMember.findFirst({
    where: {
      tenantId,
      user: { email: data.email },
    },
  });

  if (existingMember) {
    throw new Error('User is already a member of this tenant');
  }

  // Check for pending invite
  const pendingInvite = await prisma.invite.findFirst({
    where: {
      tenantId,
      email: data.email,
      acceptedAt: null,
      expiresAt: { gt: new Date() },
    },
  });

  if (pendingInvite) {
    throw new Error('An invite is already pending for this email');
  }

  // Create invite
  const invite = await prisma.invite.create({
    data: {
      email: data.email,
      tenantId,
      role: data.role,
      token: generateSecureToken(),
      expiresAt: addDays(new Date(), 7),
      senderId: inviterId,
      environmentAccess: {
        create: data.environmentAccess?.filter((e) => e.role !== null) || [],
      },
    },
    include: {
      tenant: true,
      sender: {
        select: { name: true, email: true },
      },
      environmentAccess: true,
    },
  });

  const emailDelivery = await sendInvitationEmail(invite);
  return { ...invite, emailDelivery };
}

/**
 * Cancel a pending invite
 */
export async function cancelInvite(tenantId: string, inviteId: string) {
  const invite = await prisma.invite.findFirst({
    where: {
      id: inviteId,
      tenantId,
      acceptedAt: null,
    },
  });

  if (!invite) {
    throw new Error('Invite not found');
  }

  await prisma.invite.delete({
    where: { id: inviteId },
  });
}

/**
 * Resend an invite (extends expiration)
 */
export async function resendInvite(tenantId: string, inviteId: string) {
  const invite = await prisma.invite.findFirst({
    where: {
      id: inviteId,
      tenantId,
      acceptedAt: null,
    },
  });

  if (!invite) {
    throw new Error('Invite not found');
  }

  const updated = await prisma.invite.update({
    where: { id: inviteId },
    data: {
      expiresAt: addDays(new Date(), 7),
      token: generateSecureToken(), // New token for security
    },
    include: {
      tenant: true,
      sender: { select: { name: true, email: true } },
    },
  });

  const emailDelivery = await sendInvitationEmail(updated);
  return { ...updated, emailDelivery };
}

/**
 * Get invite by token
 */
export async function getInviteByToken(token: string) {
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: {
      tenant: true,
      sender: { select: { name: true, email: true } },
      environmentAccess: true,
    },
  });

  return invite;
}

/**
 * Accept an invite
 */
export async function acceptInvite(token: string, userId: string) {
  const invite = await prisma.invite.findUnique({
    where: { token },
    include: { environmentAccess: true },
  });

  if (!invite) {
    throw new Error('Invite not found');
  }

  if (invite.expiresAt < new Date()) {
    throw new Error('Invite has expired');
  }

  if (invite.acceptedAt) {
    throw new Error('Invite has already been accepted');
  }

  // Verify user email matches invite
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });

  if (!user || user.email !== invite.email) {
    throw new Error('Email does not match invite');
  }

  // Create membership in transaction
  const member = await prisma.$transaction(async (tx) => {
    // Create tenant member
    const member = await tx.tenantMember.create({
      data: {
        userId,
        tenantId: invite.tenantId,
        role: invite.role,
        environmentAccess: {
          create: invite.environmentAccess.map((ea) => ({
            environmentId: ea.environmentId,
            role: ea.role,
          })),
        },
      },
    });

    // Mark invite as accepted
    await tx.invite.update({
      where: { id: invite.id },
      data: {
        acceptedAt: new Date(),
        recipientId: userId,
      },
    });

    return member;
  });

  return member;
}

/**
 * Update a member's role and permissions
 */
export async function updateMember(
  tenantId: string,
  memberId: string,
  data: UpdateMemberInput,
  updaterId: string
) {
  const member = await prisma.tenantMember.findUnique({
    where: { id: memberId },
  });

  if (!member || member.tenantId !== tenantId) {
    throw new Error('Member not found');
  }

  // Cannot change owner role
  if (member.role === 'OWNER' && data.role && data.role !== 'OWNER') {
    throw new Error('Cannot change owner role');
  }

  // Cannot demote yourself if you're the only owner
  if (member.userId === updaterId && data.role !== 'OWNER') {
    const ownerCount = await prisma.tenantMember.count({
      where: { tenantId, role: 'OWNER' },
    });
    if (ownerCount === 1 && member.role === 'OWNER') {
      throw new Error('Cannot demote the only owner');
    }
  }

  // Update member
  const updated = await prisma.tenantMember.update({
    where: { id: memberId },
    data: {
      role: data.role,
      environmentAccess: data.environmentAccess
        ? {
            deleteMany: {},
            create: data.environmentAccess.filter((e) => e.role !== null),
          }
        : undefined,
    },
    include: {
      user: {
        select: { id: true, email: true, name: true, image: true },
      },
      environmentAccess: true,
    },
  });

  return updated;
}

/**
 * Remove a member from a tenant
 */
export async function removeMember(
  tenantId: string,
  memberId: string,
  removerId: string
) {
  const member = await prisma.tenantMember.findUnique({
    where: { id: memberId },
  });

  if (!member || member.tenantId !== tenantId) {
    throw new Error('Member not found');
  }

  // Cannot remove owner
  if (member.role === 'OWNER') {
    throw new Error('Cannot remove tenant owner');
  }

  // Cannot remove yourself
  if (member.userId === removerId) {
    throw new Error('Cannot remove yourself');
  }

  await prisma.tenantMember.delete({
    where: { id: memberId },
  });
}

/**
 * Transfer ownership to another member
 */
export async function transferOwnership(
  tenantId: string,
  newOwnerId: string,
  currentOwnerId: string
) {
  // Verify current user is owner
  const currentMember = await prisma.tenantMember.findFirst({
    where: {
      tenantId,
      userId: currentOwnerId,
      role: 'OWNER',
    },
  });

  if (!currentMember) {
    throw new Error('Only the owner can transfer ownership');
  }

  // Verify new owner is a member
  const newOwnerMember = await prisma.tenantMember.findFirst({
    where: {
      tenantId,
      userId: newOwnerId,
    },
  });

  if (!newOwnerMember) {
    throw new Error('New owner must be a member of the tenant');
  }

  // Transfer in transaction
  await prisma.$transaction([
    prisma.tenantMember.update({
      where: { id: currentMember.id },
      data: { role: 'ADMIN' },
    }),
    prisma.tenantMember.update({
      where: { id: newOwnerMember.id },
      data: { role: 'OWNER' },
    }),
  ]);
}
