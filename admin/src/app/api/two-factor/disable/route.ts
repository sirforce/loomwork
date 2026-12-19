/**
 * Spec 069: POST { code } → turn two-factor sign-in off for the signed-in person. Needs a current code from the
 * app or a backup code (the library's own route asks for the password only, and is closed). Every other session
 * of the person ends.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { recordAudit } from '@/lib/audit';

const statusOf = (error: unknown) => {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === 'number' ? status : undefined;
};

export async function POST(request: NextRequest) {
  try {
    const requestHeaders = await headers();
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { twoFactorEnabled: true } });
    if (!user?.twoFactorEnabled) return NextResponse.json({ error: 'Two-factor sign-in is not on' }, { status: 400 });

    const body = (await request.json().catch(() => ({}))) as { code?: unknown };
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code || code.length > 40) return NextResponse.json({ error: 'Enter a code from your authenticator app, or a backup code' }, { status: 400 });

    // The current factor, checked by the library with everything around it (the lock after ten wrong codes,
    // a code never accepted twice). Six digits is the app; anything else is tried as a backup code.
    try {
      if (/^\d{6}$/.test(code)) await auth.api.verifyTOTP({ headers: requestHeaders, body: { code } });
      else await auth.api.verifyBackupCode({ headers: requestHeaders, body: { code, disableSession: true } });
    } catch (error) {
      const status = statusOf(error);
      if (status === 429) return NextResponse.json({ error: 'Too many wrong codes. Try again in 15 minutes.', code: 'ACCOUNT_TEMPORARILY_LOCKED' }, { status: 429 });
      if (status && status < 500) {
        await recordAudit({ action: 'auth.two_factor.disable_failed', category: 'AUTH', outcome: 'FAILURE', resourceType: 'user', resourceId: session.user.id });
        return NextResponse.json({ error: 'That code is not right', code: 'INVALID_CODE' }, { status: 401 });
      }
      throw error;
    }

    const [, , others] = await prisma.$transaction([
      prisma.twoFactor.deleteMany({ where: { userId: session.user.id } }),
      prisma.user.update({ where: { id: session.user.id }, data: { twoFactorEnabled: false } }),
      prisma.session.deleteMany({ where: { userId: session.user.id, token: { not: session.session.token } } }),
      prisma.session.updateMany({ where: { token: session.session.token }, data: { twoFactorVerifiedAt: null } }),
    ]);
    await recordAudit({ action: 'auth.two_factor.disabled', category: 'AUTH', resourceType: 'user', resourceId: session.user.id, metadata: { otherSessionsEnded: others.count } });
    return NextResponse.json({ enabled: false, otherSessionsEnded: others.count });
  } catch (error) {
    console.error('Error turning two-factor sign-in off:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
