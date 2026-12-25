/** The preview page's password form (spec 083, step 3). Public: see `@/lib/preview-page/action`. */
import { NextResponse, type NextRequest } from 'next/server';
import { answer, refused, start } from '@/lib/preview-page/action';
import { checkPreview } from '@/lib/preview-page/api';
import { proofCookie } from '@/lib/preview-page/seal';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const started = await start(request, 'unlock');
  if (started instanceof NextResponse) return started;
  const { token, body, proof, kept, visitor } = started;
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password || password.length > 200) return answer({ ok: false, problem: password ? 'wrong' : 'empty' }, 400);

  const checked = await checkPreview(token, { ...proof, password }, visitor);
  // Right, when the link opens or only still asks for an emailed code
  const right = checked.ok || (checked.kind === 'needs' && checked.needs === 'email_verification');
  if (!right) return refused(checked, 'wrong');
  // Kept only once it is known to be right: a wrong one sent again on every visit would lock the link
  const cookie = proofCookie(token, { ...kept, password });
  if (!cookie) return answer({ ok: false, problem: 'not-set-up' }, 500);
  return answer({ ok: true, ...(!checked.ok && { next: 'code' as const }) }, 200, cookie);
}
