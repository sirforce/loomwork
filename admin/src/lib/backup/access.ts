/**
 * Who may use backups (spec 032, spec 058 §5): the roles a route names, or a
 * super admin, using the effective role in the environment when one is named.
 * Never the read-only demo visitor, whatever their role.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { checkPermission, hasMinimumRole } from '@/lib/permissions';
import type { TenantRole } from '@prisma/client';
import { refuseDemoVisitor, visitorAreaMessage } from '@/lib/demo-visitor-guard';

export type BackupRole = 'OWNER' | 'ADMIN';

export const VISITOR_BACKUPS_MESSAGE = visitorAreaMessage('backups');

/** A 403 response when the user may not use backups of this tenant (and environment), otherwise null. */
export async function backupAccessDenied(
  userId: string,
  tenantId: string,
  roles: BackupRole[],
  message: string,
  environmentId?: string
): Promise<NextResponse | null> {
  const refused = await refuseDemoVisitor(userId, 'backups');
  if (refused) return refused;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
  if (user?.isSuperAdmin) return null;

  const required: TenantRole = roles.includes('ADMIN') && roles.includes('OWNER') ? 'ADMIN' : roles[0];

  if (environmentId) {
    const environment = await prisma.environment.findUnique({
      where: { id: environmentId },
      select: { tenantId: true },
    });
    if (!environment || environment.tenantId !== tenantId) {
      return NextResponse.json({ error: 'Environment not found' }, { status: 404 });
    }
    const permission = await checkPermission(userId, tenantId, environmentId, required);
    return permission.allowed ? null : NextResponse.json({ error: message }, { status: 403 });
  }

  const membership = await prisma.tenantMember.findFirst({
    where: { tenantId, userId },
  });
  if (!membership || !hasMinimumRole(membership.role, required)) {
    return NextResponse.json({ error: message }, { status: 403 });
  }
  return null;
}
