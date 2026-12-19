/**
 * Spec 069: a super admin turns off someone's two-factor sign-in (they lost their phone and their backup codes).
 * Every session of that person ends, they are emailed, and it is in the audit log. Not for one's own account:
 * turning one's own off needs the current factor (POST /api/two-factor/disable).
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';
import { sendEmail } from '@/lib/email/send';
import { twoFactorResetEmail } from '@/lib/email/templates';

type Params = { params: Promise<{ id: string }> };

export async function POST(_request: NextRequest, { params }: Params) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const { id } = await params;
    const actor = await prisma.user.findUnique({ where: { id: session.user.id }, select: { isSuperAdmin: true, email: true } });
    if (!actor?.isSuperAdmin) {
      await recordAudit({ action: 'auth.two_factor.reset_denied', category: 'ADMIN', outcome: 'DENIED', resourceType: 'user', resourceId: id });
      return NextResponse.json({ error: 'Only a super admin can reset two-factor sign-in' }, { status: 403 });
    }
    if (id === session.user.id) {
      return NextResponse.json({ error: 'Turn your own two-factor sign-in off under Profile → Security: it needs a current code' }, { status: 400 });
    }
    const target = await prisma.user.findUnique({ where: { id }, select: { id: true, email: true, name: true, twoFactorEnabled: true } });
    if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 });

    const [, , sessions] = await prisma.$transaction([
      prisma.twoFactor.deleteMany({ where: { userId: id } }),
      prisma.user.update({ where: { id }, data: { twoFactorEnabled: false } }),
      // Everywhere: whoever holds a session of this account is signed out
      prisma.session.deleteMany({ where: { userId: id } }),
      prisma.twoFactorUsedCode.deleteMany({ where: { userId: id } }),
    ]);

    await recordAudit({
      action: 'auth.two_factor.reset',
      category: 'ADMIN',
      resourceType: 'user',
      resourceId: id,
      resourceName: target.email,
      metadata: { wasEnabled: target.twoFactorEnabled === true, sessionsEnded: sessions.count },
    });
    const base = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3801').replace(/\/+$/, '');
    void sendEmail({ kind: 'two_factor_reset', to: target.email, ...twoFactorResetEmail({ name: target.name, by: actor.email, url: `${base}/login` }) }).catch(() => {});

    return NextResponse.json({ reset: true, sessionsEnded: sessions.count });
  } catch (error) {
    console.error('Error resetting two-factor sign-in:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
