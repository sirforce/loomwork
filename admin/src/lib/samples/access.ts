/**
 * Who may use the sample gallery (spec 058 §4): super admins, and Admins and Owners of the session's active tenant.
 * Never demo visitors, whatever their role.
 */
import { prisma } from '@/lib/db';
import { checkPermission } from '@/lib/permissions';
import { isDemoVisitor } from '@/lib/demo-visitor';

export const VISITOR_MESSAGE = 'Sample content is not available in the read-only demo.';
export const ROLE_MESSAGE = 'Only admins and owners can load sample content.';

export type GalleryAccess = { allowed: true } | { allowed: false; status: 403; error: string };

export async function galleryAccess(userId: string, sessionId: string | undefined): Promise<GalleryAccess> {
  if (await isDemoVisitor(userId)) return { allowed: false, status: 403, error: VISITOR_MESSAGE };

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
  if (user?.isSuperAdmin) return { allowed: true };

  const select = { activeTenantId: true, activeEnvironmentId: true } as const;
  const active =
    (sessionId && (await prisma.session.findFirst({ where: { id: sessionId, userId }, select }))) ||
    (await prisma.session.findFirst({ where: { userId }, orderBy: { createdAt: 'desc' }, select }));
  if (!active?.activeTenantId) return { allowed: false, status: 403, error: ROLE_MESSAGE };

  const permission = await checkPermission(userId, active.activeTenantId, active.activeEnvironmentId ?? '', 'ADMIN');
  return permission.allowed ? { allowed: true } : { allowed: false, status: 403, error: ROLE_MESSAGE };
}
