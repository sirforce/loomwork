/**
 * A member goes to sign in to open a team preview link (spec 083, step 3). The link they were opening is put in
 * a sealed cookie, not in the sign-in page's address: an address is seen by more than the person (history,
 * logs), and the token is the link's secret. `/preview/return` reads it once they are signed in.
 *
 * Only for a link the API says needs a sign-in: for any other address this leads back to the page, with no cookie.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { checkPreview, visitorOf } from '@/lib/preview-page/api';
import { previewPageHeaders, previewPath, PREVIEW_RETURN } from '@/lib/preview-page/paths';
import { returnCookie } from '@/lib/preview-page/seal';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const path = previewPath(request.nextUrl.pathname);
  const token = path?.action === 'sign-in' ? path.token : null;
  // (A relative address: behind a proxy this server does not know its own public one)
  const to = (location: string) => new NextResponse(null, { status: 303, headers: { ...previewPageHeaders(), Location: location } });
  if (!token) return to('/login');
  const checked = await checkPreview(token, {}, visitorOf(request.headers));
  const team = !checked.ok && checked.kind === 'needs' && checked.needs === 'login';
  const cookie = team ? returnCookie(token) : null;
  if (!cookie) return to(`/preview/${token}`);
  const response = to(`/login?callbackUrl=${encodeURIComponent(PREVIEW_RETURN)}`);
  response.cookies.set(cookie.name, cookie.value, { httpOnly: true, secure: cookie.secure, sameSite: cookie.sameSite, path: cookie.path, maxAge: cookie.maxAge });
  return response;
}
