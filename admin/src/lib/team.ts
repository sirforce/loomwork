import { randomBytes } from 'crypto';
import { prisma } from './db';
import type { TenantRole } from '@prisma/client';
import { sendEmail } from './email/send';
import { appUrl } from './email/config';
import { invitationEmail } from './email/templates';
import { canGrantRole, canManageMember, isTenantRole } from './permissions';

/** What happened to the invitation email: sent, logged (development), not_configured or failed */
export type InviteEmailDelivery = 'sent' | 'logged' | 'not_configured' | 'failed';

/** Invite and membership emails are compared and stored in lower case. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export interface ActorContext {
  userId: string;
  /** Tenant-level role of the actor, or OWNER when they are a super admin. */
  role: TenantRole;
  isSuperAdmin?: boolean;
}

/** Public fields of an invite (never the token). */
export type PublicInvite = {
  id: string;
  email: string;
  role: TenantRole;
  expiresAt: Date;
  createdAt: Date;
  tenantId: string;
  senderId: string;
  acceptedAt: Date | null;
  recipientId: string | null;
  sender: { name: string | null; email: string };
  environmentAccess: { environmentId: string; role: TenantRole }[];
};

async function assertEnvironmentAccess(
  tenantId: string,
  environmentAccess: { environmentId: string; role: TenantRole }[] | undefined,
  actor: ActorContext
): Promise<{ environmentId: string; role: TenantRole }[]> {
  if (!environmentAccess?.length) return [];
  const envIds = [...new Set(environmentAccess.map((e) => e.environmentId))];
  const environments = await prisma.environment.findMany({
    where: { tenantId, id: { in: envIds } },
    select: { id: true },
  });
  if (environments.length !== envIds.length) {
    throw new Error('Environment does not belong to this tenant');
  }
  const out: { environmentId: string; role: TenantRole }[] = [];
  for (const entry of environmentAccess) {
    if (entry.role === null || entry.role === undefined) continue;
    if (!isTenantRole(entry.role)) throw new Error('Invalid role');
    if (!canGrantRole(actor.role, entry.role, actor.isSuperAdmin === true)) {
      throw new Error('Cannot grant a role at or above your own');
    }
    out.push({ environmentId: entry.environmentId, role: entry.role });
  }
  return out;
}

function assertGrantableRole(actor: ActorContext, role: unknown): TenantRole {
  if (!isTenantRole(role)) throw new Error('Invalid role');
  if (!canGrantRole(actor.role, role, actor.isSuperAdmin === true)) {
    throw new Error(role === 'OWNER' ? 'Only owners can manage owners' : 'Cannot grant a role at or above your own');
  }
  return role;
}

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
  actor: ActorContext,
  data: InviteMemberInput
) {
  const email = normalizeEmail(data.email);
  if (!email || !email.includes('@')) {
    throw new Error('A valid email is required');
  }
  const role = assertGrantableRole(actor, data.role);
  const environmentAccess = await assertEnvironmentAccess(tenantId, data.environmentAccess, actor);

  // Check if user already a member (compare lower-case)
  const existingMember = await prisma.tenantMember.findFirst({
    where: {
      tenantId,
      user: { email },
    },
  });

  if (existingMember) {
    throw new Error('User is already a member of this tenant');
  }

  // Check for pending invite
  const pendingInvite = await prisma.invite.findFirst({
    where: {
      tenantId,
      email,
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
      email,
      tenantId,
      role,
      token: generateSecureToken(),
      expiresAt: addDays(new Date(), 7),
      senderId: actor.userId,
      environmentAccess: {
        create: environmentAccess,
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
  const { token: _token, ...publicInvite } = invite;
  return { ...publicInvite, emailDelivery };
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

  // Verify user email matches invite (case-insensitive). The invite token was emailed to that
  // address, so holding it proves control of the mailbox: mark the account verified when it isn't.
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, emailVerified: true },
  });

  if (!user || normalizeEmail(user.email) !== normalizeEmail(invite.email)) {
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

    if (!user.emailVerified) {
      await tx.user.update({
        where: { id: userId },
        data: { emailVerified: true },
      });
    }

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
  actor: ActorContext
) {
  const member = await prisma.tenantMember.findUnique({
    where: { id: memberId },
  });

  if (!member || member.tenantId !== tenantId) {
    throw new Error('Member not found');
  }

  if (!canManageMember(actor.role, member.role, actor.isSuperAdmin === true)) {
    throw new Error(
      member.role === 'OWNER' ? 'Only owners can manage owners' : 'Cannot change a member at or above your own role'
    );
  }

  let nextRole: TenantRole | undefined;
  if (data.role !== undefined) {
    nextRole = assertGrantableRole(actor, data.role);
  }

  // Cannot demote yourself if you're the only owner
  if (member.userId === actor.userId && nextRole !== undefined && nextRole !== 'OWNER') {
    const ownerCount = await prisma.tenantMember.count({
      where: { tenantId, role: 'OWNER' },
    });
    if (ownerCount === 1 && member.role === 'OWNER') {
      throw new Error('Cannot demote the only owner');
    }
  }

  const environmentAccess =
    data.environmentAccess !== undefined
      ? await assertEnvironmentAccess(tenantId, data.environmentAccess, actor)
      : undefined;

  // Update member
  const updated = await prisma.tenantMember.update({
    where: { id: memberId },
    data: {
      role: nextRole,
      environmentAccess: environmentAccess
        ? {
            deleteMany: {},
            create: environmentAccess,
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
  actor: ActorContext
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

  if (!canManageMember(actor.role, member.role, actor.isSuperAdmin === true)) {
    throw new Error('Cannot remove a member at or above your own role');
  }

  // Cannot remove yourself
  if (member.userId === actor.userId) {
    throw new Error('Cannot remove yourself');
  }

  await prisma.tenantMember.delete({
    where: { id: memberId },
  });

  // Drop a stale active selection so a removed member can't keep using this tenant's environment ids
  await prisma.session.updateMany({
    where: { userId: member.userId, activeTenantId: tenantId },
    data: { activeTenantId: null, activeEnvironmentId: null },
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
