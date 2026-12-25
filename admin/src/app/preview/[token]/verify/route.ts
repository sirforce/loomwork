/** The preview page checks an emailed code (spec 083, step 3). Public: see `@/lib/preview-page/action`. */
import { NextResponse, type NextRequest } from 'next/server';
import { answer, emailOf, refused, start } from '@/lib/preview-page/action';
import { verifyCode } from '@/lib/preview-page/api';
import { proofCookie } from '@/lib/preview-page/seal';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const started = await start(request, 'verify');
  if (started instanceof NextResponse) return started;
  const { token, body, kept, visitor } = started;
  const email = emailOf(body.email);
  // (Whatever a pasted code came with: spaces, a dash, a full stop)
  const code = typeof body.code === 'string' ? body.code.replace(/\D/g, '') : '';
  if (!email || !/^\d{6}$/.test(code)) return answer({ ok: false, problem: 'empty' }, 400);

  const verified = await verifyCode(token, email, code, visitor);
  if (!verified.ok) return verified.kind === 'wrong' ? answer({ ok: false, problem: 'wrong' }, 400) : refused(verified, 'wrong');
  // The pass is what the API gave for this address and link; it is kept as the API means it to be: by the
  // reviewer's browser only, here in the sealed cookie of this link, until the pass ends
  const cookie = proofCookie(token, { ...kept, pass: verified.pass }, verified.until);
  if (!cookie) return answer({ ok: false, problem: 'not-set-up' }, 500);
  return answer({ ok: true }, 200, cookie);
}
