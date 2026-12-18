import { NextResponse } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';
import type { NextRequest } from 'next/server';
import { allowMutatingApiRequest } from '@/lib/origin-check';

// Public paths that don't require authentication
const publicPaths = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/api/auth',
  '/invite', // Allow invite acceptance pages
];

// The CMS API requires trailing slashes, so requests
// proxied through /api/cms/ must keep theirs.
const KEEP_TRAILING_SLASH_PREFIX = '/api/cms/';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // next.config sets skipTrailingSlashRedirect; reproduce Next's default
  // redirect (/foo/ -> /foo) everywhere except the CMS proxy.
  if (
    pathname.length > 1 &&
    pathname.endsWith('/') &&
    !pathname.startsWith(KEEP_TRAILING_SLASH_PREFIX)
  ) {
    // Plain URL: NextURL re-appends the trailing slash it parsed
    const url = new URL(request.url);
    url.pathname = pathname.replace(/\/+$/, '');
    return NextResponse.redirect(url, 308);
  }

  // Custom /api/* mutations (not BetterAuth): same-origin only
  const origin = allowMutatingApiRequest(request);
  if (!origin.ok) {
    return NextResponse.json({ error: origin.error }, { status: origin.status });
  }

  // Allow public paths and API routes
  if (publicPaths.some((path) => pathname.startsWith(path))) {
    return NextResponse.next();
  }

  // Check for session cookie. Over HTTPS BetterAuth names it "__Secure-better-auth.session_token", so use its helper,
  // which knows both names (checking only the plain name made every HTTPS sign-in loop back to /login)
  const sessionCookie = getSessionCookie(request);

  // If no session, redirect to login
  if (!sessionCookie) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // For super admin paths, we need to check server-side
  // The actual check happens in the page/layout components
  // This middleware just ensures there's a session

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     */
    '/((?!_next/static|_next/image|favicon.ico|public).*)',
  ],
};
