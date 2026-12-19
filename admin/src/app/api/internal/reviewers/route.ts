/**
 * POST /api/internal/reviewers: the CMS API asks which of a review step's reviewers can decide in an environment,
 * and who its Admins are (spec 068). Only the Admin UI knows who is a member.
 *
 * There is no session: the request is signed with the provisioning secret the two services share (as the Admin
 * UI signs who is acting when it calls the API). It is a question; it changes nothing.
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { cleanEmails, reviewersAnswer, signReviewersAnswer, verifyReviewersQuestion } from '@/lib/reviewers';

const notFound = () => NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 32_000) return notFound();
  let body: { environment_id?: unknown; emails?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return notFound();
  }
  const environmentId = typeof body?.environment_id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(body.environment_id) ? body.environment_id : null;
  // One answer for everything that is not a signed question about a real environment
  if (!environmentId || !verifyReviewersQuestion(request.headers.get('x-loomwork-signature'), environmentId, raw)) return notFound();
  const emails = cleanEmails(body.emails);
  if (!emails) return NextResponse.json({ error: 'emails must list up to 50 addresses' }, { status: 400 });
  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { id: true, tenantId: true } });
  if (!environment) return notFound();
  // The answer is signed too, bound to the question: the API believes nothing else on this address
  const answer = JSON.stringify(await reviewersAnswer(environment.tenantId, environment.id, emails));
  return new NextResponse(answer, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Loomwork-Signature': signReviewersAnswer(request.headers.get('x-loomwork-signature') ?? '', answer) },
  });
}
