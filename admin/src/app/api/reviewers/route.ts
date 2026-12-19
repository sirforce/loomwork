/**
 * POST /api/reviewers: which of these addresses belong to members who can decide a form review in an environment
 * (spec 068). The pipeline designer asks before a review step is saved, to warn about reviewers who could not
 * decide. Editors and above in that environment (the people who design pipelines); it changes nothing.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { checkPermission } from '@/lib/permissions';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';
import { cleanEmails, reviewersAnswer } from '@/lib/reviewers';
import { sessionToken, tenantEntryResponse } from '@/lib/two-factor/gate';

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const refused = await refuseDemoVisitor(session.user.id, 'team');
  if (refused) return refused;

  const body = (await request.json().catch(() => null)) as { environment_id?: unknown; emails?: unknown } | null;
  const environmentId = typeof body?.environment_id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(body.environment_id) ? body.environment_id : null;
  const environment = environmentId ? await prisma.environment.findUnique({ where: { id: environmentId }, select: { id: true, tenantId: true } }) : null;
  const permission = environment ? await checkPermission(session.user.id, environment.tenantId, environment.id, 'EDITOR') : null;
  // The same answer whether the environment does not exist or is not theirs
  if (!environment || !permission?.allowed) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  // Spec 069: the environment is named in the body, where the middleware cannot see it
  const twoFactor = await tenantEntryResponse(sessionToken(session), environment.tenantId);
  if (twoFactor) return twoFactor;

  const emails = cleanEmails(body?.emails);
  if (!emails) return NextResponse.json({ error: 'emails must list up to 50 addresses' }, { status: 400 });
  const { can } = await reviewersAnswer(environment.tenantId, environment.id, emails);
  return NextResponse.json({ can, cannot: emails.filter((e) => !can.includes(e)) }, { headers: { 'Cache-Control': 'no-store' } });
}
