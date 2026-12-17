import { NextResponse } from 'next/server';
import { prisma } from './db';
import { checkPermission } from './permissions';

/**
 * Guard for the API key routes: Owners, Admins and super admins only, by the member's role in this environment
 * (a per-environment role overrides the tenant role), and only for an environment of the tenant in the URL.
 * Returns the response to send when refused, or null to go on.
 */
export async function refuseUnlessKeyManager(userId: string, tenantId: string, environmentId: string): Promise<NextResponse | null> {
  const permission = await checkPermission(userId, tenantId, environmentId, 'ADMIN');
  if (!permission.allowed) {
    return NextResponse.json({ error: 'Only owners and admins can manage API keys' }, { status: 403 });
  }
  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { tenantId: true } });
  if (!environment || environment.tenantId !== tenantId) {
    return NextResponse.json({ error: 'Environment not found' }, { status: 404 });
  }
  return null;
}
