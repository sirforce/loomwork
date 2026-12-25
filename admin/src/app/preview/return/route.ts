/**
 * Back from signing in, to the team preview link the person was opening (spec 083, step 3). Which link is in the
 * sealed cookie `sign-in` set; it is read once and removed. Without it, the dashboard. This address shows nothing.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { previewPageHeaders } from '@/lib/preview-page/paths';
import { readReturn, RETURN_COOKIE } from '@/lib/preview-page/seal';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest): Promise<NextResponse> {
  const token = readReturn(request.cookies.get(RETURN_COOKIE)?.value);
  const response = new NextResponse(null, { status: 303, headers: { ...previewPageHeaders(), Location: token ? `/preview/${token}` : '/dashboard' } });
  response.cookies.set(RETURN_COOKIE, '', { httpOnly: true, path: '/preview/return', maxAge: 0 });
  return response;
}
