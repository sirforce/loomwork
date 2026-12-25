/** The preview page asks for an emailed code (spec 083, step 3). Public: see `@/lib/preview-page/action`. */
import { NextResponse, type NextRequest } from 'next/server';
import { answer, emailOf, refused, start } from '@/lib/preview-page/action';
import { requestCode } from '@/lib/preview-page/api';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const started = await start(request, 'code');
  if (started instanceof NextResponse) return started;
  const email = emailOf(started.body.email);
  if (!email) return answer({ ok: false, problem: 'empty' }, 400);
  // The same answer whether or not the address is on the link's list: the list cannot be probed from here either
  const asked = await requestCode(started.token, email, started.visitor);
  return asked.ok ? answer({ ok: true }) : refused(asked, 'unavailable');
}
