import { NextResponse } from 'next/server';
import { getSessionCookie } from 'better-auth/cookies';
import type { NextRequest } from 'next/server';
import { allowMutatingApiRequest } from '@/lib/origin-check';
import { gateRequest, refusalBody, refusalStatus } from '@/lib/two-factor/gate';
import { allowPreviewRequest, previewPageHeaders, previewPath } from '@/lib/preview-page/paths';

// Public paths that don't require authentication
const publicPaths = [
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/api/auth',
  '/invite', // Allow invite acceptance pages
  // Spec 068: the CMS API's signed question about reviewers. It has no session; the route checks the signature.
  '/api/internal/',
  // Spec 069: what the sign-in pages need before anyone is signed in (which captcha, whether links can be sent)
  '/api/auth-config',
  // Spec 069: the code page. After a correct password there is no session yet (only the library's pending
  // sign-in cookie), so it cannot be behind the session check. It shows nothing by itself.
  '/two-factor',
];

/** Spec 068: an email action link's two parameters, kept through sign-in. Nothing else of a query string is. */
const DECIDE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const TOKEN = /^v1\.\d{1,12}\.[A-Za-z0-9_-]{43}$/;

// The CMS API requires trailing slashes, so requests
// proxied through /api/cms/ must keep theirs.
const KEEP_TRAILING_SLASH_PREFIX = '/api/cms/';

export async function middleware(request: NextRequest) {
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

  // Spec 083: the public preview page, the one place a person without a session sees a tenant's content. Only
  // the exact addresses `previewPath` knows are open; the page and its actions decide what is shown. Every
  // answer from them is marked: not stored, not indexed, not framed, no address given to other sites.
  const preview = previewPath(pathname);
  if (preview) {
    const allowed = allowPreviewRequest(request, preview);
    const response = allowed.ok ? NextResponse.next() : NextResponse.json({ ok: false, error: allowed.error }, { status: allowed.status });
    for (const [name, value] of Object.entries(previewPageHeaders())) response.headers.set(name, value);
    return response;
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
    const decide = request.nextUrl.searchParams.get('decide');
    const token = request.nextUrl.searchParams.get('t');
    const action = pathname.startsWith('/open/') && decide && token && DECIDE.test(decide) && TOKEN.test(token) ? `?decide=${encodeURIComponent(decide)}&t=${encodeURIComponent(token)}` : '';
    // Spec 071: a mention mail names its review note; it is kept through sign-in, as the action link's two are
    const note = request.nextUrl.searchParams.get('note');
    const noted = !action && note && /^[A-Za-z0-9]{1,40}$/.test(note) ? `?note=${note}` : '';
    loginUrl.searchParams.set('callbackUrl', `${pathname}${action}${noted}`);
    return NextResponse.redirect(loginUrl);
  }

  // Spec 069: two-factor sign-in. A session that owes its second factor, or a person who must set one up before
  // entering this tenant, goes no further: pages are sent to the page that settles it, API calls are refused.
  // Asked of the database on every request, so that requiring it or resetting it takes effect at once. The same
  // look-up ends a session whose row is gone (a reset, signing out elsewhere), whatever the library's cached copy says.
  const refusal = await gateRequest({ pathname, headers: request.headers, environmentHeader: request.headers.get('x-loomwork-environment') });
  if (refusal) {
    if (pathname.startsWith('/api/')) return NextResponse.json(refusalBody(refusal), { status: refusalStatus(refusal) });
    const target = new URL(refusal.url, request.url);
    if (request.method === 'GET' && pathname !== '/') target.searchParams.set('callbackUrl', pathname);
    return NextResponse.redirect(target);
  }

  // For super admin paths, we need to check server-side
  // The actual check happens in the page/layout components

  return NextResponse.next();
}

export const config = {
  // Node, not the edge runtime: the two-factor rule reads the session from the database
  runtime: 'nodejs',
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     * - the upload of a blog export file (spec 074): exactly that path, with or without its trailing slash.
     *   A body that passes here is held in memory and cut at 10 MB; the content proxy runs this file's checks
     *   for that one request itself (see isImportUpload) and streams the body on.
     */
    '/((?!_next/static|_next/image|favicon.ico|public|api/cms/admin/imports/blog/?$).*)',
  ],
};
