/**
 * Who may use backups (spec 032, spec 058 §5): the roles a route names, or a
 * super admin. Never the read-only demo visitor, whatever their role.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { refuseDemoVisitor, visitorAreaMessage } from '@/lib/demo-visitor-guard';

export type BackupRole = 'OWNER' | 'ADMIN';

export const VISITOR_BACKUPS_MESSAGE = visitorAreaMessage('backups');

/** A 403 response when the user may not use backups of this tenant, otherwise null. */
export async function backupAccessDenied(
  userId: string,
  tenantId: string,
  roles: BackupRole[],
  message: string
): Promise<NextResponse | null> {
  const refused = await refuseDemoVisitor(userId, 'backups');
  if (refused) return refused;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
  if (user?.isSuperAdmin) return null;
  const membership = await prisma.tenantMember.findFirst({
    where: { tenantId, userId, role: roles.length === 1 ? roles[0] : { in: roles } },
  });
  return membership ? null : NextResponse.json({ error: message }, { status: 403 });
}
