/**
 * POST /api/internal/members: the CMS API asks who the members of an environment are, to check the mentions of
 * a review note and to fill a picker (spec 071). Only the Admin UI knows who is a member.
 *
 * There is no session: the request is signed with the provisioning secret the two services share, and so is the
 * answer, bound to its question. It is a question; it changes nothing.
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { mentionableMembers, signMembersAnswer, verifyMembersQuestion } from '@/lib/reviewers';

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 4000) return notFound();
  let body: { environment_id?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return notFound();
  }
  const environmentId = typeof body?.environment_id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(body.environment_id) ? body.environment_id : null;
  // One answer for everything that is not a signed question about a real environment
  if (!environmentId || !verifyMembersQuestion(request.headers.get('x-loomwork-signature'), environmentId, raw)) return notFound();
  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { id: true, tenantId: true } });
  if (!environment) return notFound();
  const answer = JSON.stringify({ members: await mentionableMembers(environment.tenantId, environment.id) });
  return new NextResponse(answer, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Loomwork-Signature': signMembersAnswer(request.headers.get('x-loomwork-signature') ?? '', answer) },
  });
}
