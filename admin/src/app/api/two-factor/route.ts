/**
 * Spec 069: GET → where the signed-in person stands with two-factor sign-in: on or off, whether this session has
 * given its second factor, how many backup codes are left, and why it is required of them (if it is).
 */
import { NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { backupCodesLeft } from '@/lib/two-factor/codes';
import { superAdminsMustEnrol } from '@/lib/two-factor/standing';

export async function GET() {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const [user, factor, current, credential, requiring] = await Promise.all([
      prisma.user.findUnique({ where: { id: session.user.id }, select: { twoFactorEnabled: true, isSuperAdmin: true, isDemoVisitor: true } }),
      prisma.twoFactor.findFirst({ where: { userId: session.user.id }, select: { backupCodes: true, verified: true } }),
      prisma.session.findUnique({ where: { token: session.session.token }, select: { twoFactorVerifiedAt: true } }),
      prisma.account.findFirst({ where: { userId: session.user.id, providerId: 'credential' }, select: { id: true } }),
      prisma.tenant.findMany({ where: { requireTwoFactor: true, members: { some: { userId: session.user.id } } }, select: { name: true }, orderBy: { name: 'asc' } }),
    ]);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const enabled = user.twoFactorEnabled === true;
    return NextResponse.json({
      enabled,
      // The demo visitor is a shared, read-only account: no second factor
      available: !user.isDemoVisitor,
      sessionVerified: current?.twoFactorVerifiedAt != null,
      backupCodesLeft: enabled ? backupCodesLeft(factor?.backupCodes) : 0,
      hasPassword: credential !== null,
      required: {
        superAdmin: user.isSuperAdmin && superAdminsMustEnrol(),
        tenants: requiring.map((t) => t.name),
      },
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Error reading two-factor status:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
