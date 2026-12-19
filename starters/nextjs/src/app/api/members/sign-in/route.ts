import { NextResponse } from 'next/server';
import { config } from '@/lib/config';
import { checkDemoSignIn, members, sealSession, sessionCookie } from '@/lib/members';

/**
 * DEMO sign-in: one shared passphrase. Replace this route with your real sign-in, and keep the last three lines:
 * decide who the visitor is and which access tags they hold, then set the session cookie.
 *
 * A form post from another site is refused (the Origin must be this site), and the cookie is SameSite=Lax.
 *
 * NOT for production as it is: there is no limit on guesses at the passphrase, and one passphrase for everyone
 * is not a sign-in. It is here so that the example runs end to end.
 */
export async function POST(request: Request) {
  const back = (error?: string) => NextResponse.redirect(new URL(`/members${error ? `?error=${error}` : ''}`, config.siteUrl), 303);
  if (!members.enabled()) return new NextResponse('Not found', { status: 404 });
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(config.siteUrl).origin) return new NextResponse('Forbidden', { status: 403 });
  if (!members.demoPassphrase()) return back('off');

  const form = await request.formData().catch(() => null);
  const who = checkDemoSignIn(form?.get('passphrase'));
  if (!who) return back('wrong');

  const response = back();
  response.cookies.set(sessionCookie(sealSession(who)));
  return response;
}
