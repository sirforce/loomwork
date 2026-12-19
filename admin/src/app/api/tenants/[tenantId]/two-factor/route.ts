/**
 * Spec 069: whether a tenant requires two-factor sign-in of its members.
 *
 * GET → { required, canEdit, members: { total, enrolled } } for members with the Admin role or above.
 * PUT { required } → owners and super admins.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';

type Params = { params: Promise<{ tenantId: string }> };

async function access(tenantId: string, userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } });
  if (user?.isSuperAdmin) return { isSuperAdmin: true, role: 'OWNER' as const };
  const membership = await prisma.tenantMember.findFirst({ where: { tenantId, userId }, select: { role: true } });
  return { isSuperAdmin: false, role: membership?.role ?? null };
}

export async function GET(_request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { tenantId } = await params;
    const { isSuperAdmin, role } = await access(tenantId, session.user.id);
    if (!isSuperAdmin && role !== 'OWNER' && role !== 'ADMIN') {
      return NextResponse.json({ error: 'You do not have access to this tenant\'s sign-in settings' }, { status: 403 });
    }
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { requireTwoFactor: true } });
    if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    const [total, enrolled] = await Promise.all([
      prisma.tenantMember.count({ where: { tenantId } }),
      prisma.tenantMember.count({ where: { tenantId, user: { twoFactorEnabled: true } } }),
    ]);
    return NextResponse.json({ required: tenant.requireTwoFactor, canEdit: isSuperAdmin || role === 'OWNER', members: { total, enrolled } });
  } catch (error) {
    console.error('Error reading the two-factor policy:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { tenantId } = await params;
    const { isSuperAdmin, role } = await access(tenantId, session.user.id);
    if (!isSuperAdmin && role !== 'OWNER') {
      await recordAudit({ action: 'tenant.two_factor.required_change_denied', category: 'ADMIN', outcome: 'DENIED', resourceType: 'tenant', resourceId: tenantId, tenantId });
      return NextResponse.json({ error: 'Only an owner can change whether two-factor sign-in is required' }, { status: 403 });
    }
    const body = (await request.json().catch(() => ({}))) as { required?: unknown };
    if (typeof body.required !== 'boolean') return NextResponse.json({ error: 'required must be true or false' }, { status: 400 });
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { requireTwoFactor: true } });
    if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    if (tenant.requireTwoFactor !== body.required) {
      await prisma.tenant.update({ where: { id: tenantId }, data: { requireTwoFactor: body.required } });
    }
    await recordAudit({
      action: 'tenant.two_factor.required_changed',
      category: 'ADMIN',
      resourceType: 'tenant',
      resourceId: tenantId,
      tenantId,
      metadata: { from: tenant.requireTwoFactor, to: body.required },
    });
    return NextResponse.json({ required: body.required });
  } catch (error) {
    console.error('Error updating the two-factor policy:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
