/**
 * What the preview page's four actions share (spec 083, step 3): the checks before anything is read, the answer
 * in one shape, and the cookie. The middleware runs the same address and origin checks first; they are repeated
 * here so that an action is safe by itself.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { allowPreviewRequest, previewPageHeaders, previewPath, type PreviewPost } from './paths';
import { PREVIEW_COOKIE, readKept, type CookieToSet, type Kept, type Proof } from './seal';
import { visitorOf, type Refusal } from './api';
import type { FormProblem } from './words';

export const MAX_BODY = 8_000;

export interface Answer {
  ok: boolean;
  problem?: FormProblem;
  retry_after?: number | null;
  /** The link still asks for something else (a code after a right password) */
  next?: 'code';
  /** A response that replaced this browser's earlier one */
  changed?: boolean;
}

export function answer(body: Answer, status = body.ok ? 200 : 400, cookie?: CookieToSet | null): NextResponse {
  const response = NextResponse.json(body, { status, headers: previewPageHeaders() });
  if (cookie) response.cookies.set(cookie.name, cookie.value, { httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, path: cookie.path, maxAge: cookie.maxAge });
  return response;
}

/** How an API refusal is said to a form */
export function refused(refusal: Refusal, needs: FormProblem = 'wrong'): NextResponse {
  switch (refusal.kind) {
    case 'needs':
      return answer({ ok: false, problem: refusal.needs === 'login' ? 'sign-in' : needs }, 401);
    case 'expired':
      return answer({ ok: false, problem: 'expired' }, 410);
    case 'gone':
      return answer({ ok: false, problem: 'gone' }, 404);
    case 'limited':
      return answer({ ok: false, problem: 'limited', retry_after: refusal.retryAfter }, 429);
    default:
      return answer({ ok: false, problem: 'unavailable' }, 503);
  }
}

export interface Started {
  token: string;
  body: Record<string, unknown>;
  /** What opens the link */
  proof: Proof;
  /** Everything the cookie holds (the proof, and the id of the response this browser sent) */
  kept: Kept;
  visitor: string | null;
}

/**
 * The body as text, or null when it is longer than `max`: a declared length that is too long is refused before
 * a byte is read, and reading stops at the limit whatever was declared.
 */
export async function readCapped(request: Request, max = MAX_BODY): Promise<string | null> {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** The token, the JSON body and what the reviewer has shown so far; or the refusal to send */
export async function start(request: NextRequest, action: PreviewPost): Promise<Started | NextResponse> {
  const path = previewPath(request.nextUrl.pathname);
  if (!path || path.action !== action || !path.token) return answer({ ok: false, problem: 'gone' }, 404);
  const allowed = allowPreviewRequest(request, path);
  if (!allowed.ok) return NextResponse.json({ ok: false, error: allowed.error }, { status: allowed.status, headers: previewPageHeaders() });

  let body: unknown;
  try {
    const text = await readCapped(request);
    if (text === null) return answer({ ok: false, problem: 'too-long' }, 413);
    body = JSON.parse(text);
  } catch {
    return answer({ ok: false, problem: 'empty' }, 400);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return answer({ ok: false, problem: 'empty' }, 400);
  const kept = readKept(path.token, request.cookies.get(PREVIEW_COOKIE)?.value);
  const proof: Proof = { ...(kept.password && { password: kept.password }), ...(kept.pass && { pass: kept.pass }) };
  return { token: path.token, body: body as Record<string, unknown>, proof, kept, visitor: visitorOf(request.headers) };
}

const EMAIL = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,255}\.[^\s@<>".]{2,63}$/;
/** A trimmed, lower-cased address, or null */
export function emailOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : null;
}
