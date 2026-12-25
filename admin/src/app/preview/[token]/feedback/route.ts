/**
 * The preview page's response form (spec 083, step 3). Public: see `@/lib/preview-page/action`. It needs the same
 * proof as opening the link (the sealed cookie); only for a team link is the Admin session looked at.
 *
 * A reviewer who is not known by an address or a name can change their own response: the id of the response this
 * browser sent is kept in the link's sealed cookie, and sent back to the API, which replaces that one. Another
 * browser has no id and adds a response of its own.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { answer, refused, start } from '@/lib/preview-page/action';
import { sendFeedback, type Verdict } from '@/lib/preview-page/api';
import { memberFeedback } from '@/lib/preview-page/member';
import { proofCookie } from '@/lib/preview-page/seal';
import { COMMENT_MAX, NAME_MAX } from '@/lib/preview-page/words';

export const dynamic = 'force-dynamic';

const VERDICTS: readonly string[] = ['approved', 'changes_requested', 'neutral'];

export async function POST(request: NextRequest): Promise<NextResponse> {
  const started = await start(request, 'feedback');
  if (started instanceof NextResponse) return started;
  const { token, body, proof, kept, visitor } = started;
  if (typeof body.feedback !== 'string' || !VERDICTS.includes(body.feedback)) return answer({ ok: false, problem: 'choose' }, 400);
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  if (comment.length > COMMENT_MAX) return answer({ ok: false, problem: 'too-long' }, 400);
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, NAME_MAX) : '';
  const verdict = { feedback: body.feedback as Verdict, ...(comment && { comment }) };

  // A name, and this browser's earlier response, only where the reviewer is not known by an address
  const anonymous = !proof.pass;
  const sent = await sendFeedback(token, proof, { ...verdict, ...(anonymous && name && { name }), ...(anonymous && kept.response && { response_id: kept.response }) }, visitor);
  if (sent.ok) {
    const changed = anonymous && !!kept.response && sent.responseId === kept.response;
    const cookie = anonymous && sent.responseId ? proofCookie(token, { ...kept, response: sent.responseId }) : null;
    return answer({ ok: true, ...(changed && { changed }) }, 201, cookie);
  }
  if (sent.kind === 'full') return answer({ ok: false, problem: 'full' }, 400);
  if (sent.kind === 'needs' && sent.needs === 'login') {
    const member = await memberFeedback(token, request.headers, verdict);
    if (member.ok) return answer({ ok: true }, 201);
    const problem = member.why === 'expired' ? 'expired' : member.why === 'gone' ? 'gone' : member.why === 'unavailable' ? 'unavailable' : 'sign-in';
    return answer({ ok: false, problem }, problem === 'sign-in' ? 401 : 400);
  }
  return refused(sent, 'wrong');
}
