import { NextResponse, type NextRequest } from 'next/server';
import type { Redirect } from '@loomwork-cms/client';
import { matchRedirect } from '@/lib/loomwork/site';
import { safeRedirectPath, safeUrl } from '@/lib/loomwork/urls';

/**
 * Proxy (Next.js 16's name for middleware):
 * 1. applies the redirects managed in Loomwork (GET /v2/seo/redirects/, cached in memory);
 * 2. routes locales: "/fr/…" goes to the fr tree; default-locale URLs have no prefix and
 *    are rewritten to /<default locale>/… internally; "/<default locale>/…" redirects to
 *    the unprefixed URL so every page has one address.
 */

const TTL_MS = 60_000;
type Settings = { redirects: Redirect[]; locales: string[]; defaultLocale: string };
let cached: { at: number; value: Settings } | null = null;

async function api<T>(path: string): Promise<T | null> {
  const base = (process.env.LOOMWORK_API_INTERNAL_URL || process.env.LOOMWORK_API_URL || '').replace(/\/+$/, '');
  const token = process.env.LOOMWORK_READ_TOKEN ?? '';
  if (!base || !token) return null;
  try {
    const res = await fetch(`${base}/v2${path}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${token}` },
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

async function settings(): Promise<Settings> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const [redirects, site] = await Promise.all([
    api<{ data: Redirect[] }>('/seo/redirects/'),
    api<{ data: { locales?: string[]; default_locale?: string } }>('/seo/site/'),
  ]);
  const defaultLocale = site?.data?.default_locale ?? cached?.value.defaultLocale ?? 'en';
  const value: Settings = {
    redirects: redirects?.data ?? cached?.value.redirects ?? [],
    defaultLocale,
    locales: site?.data?.locales?.length ? site.data.locales : cached?.value.locales ?? [defaultLocale],
  };
  cached = { at: Date.now(), value };
  return value;
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const { redirects, locales, defaultLocale } = await settings();

  const redirect = matchRedirect(redirects, pathname);
  if (redirect) {
    if (redirect.status === 410 || !redirect.to) return new NextResponse('Gone', { status: 410 });
    const origin = process.env.SITE_URL || request.nextUrl.origin;
    const to = redirect.to.startsWith('/')
      ? safeRedirectPath(redirect.to + (redirect.to.includes('?') ? '' : search), origin, '')
      : safeUrl(redirect.to);
    if (!to || to === '#') return new NextResponse('Gone', { status: 410 });
    const target = new URL(to, request.url);
    return NextResponse.redirect(target, redirect.status);
  }

  const first = pathname.split('/')[1] ?? '';
  // The member's tree is reached only by the rewrite below, never by its own address
  if (isMemberView(pathname, locales)) return new NextResponse('Not found', { status: 404 });
  if (first === defaultLocale) {
    const rest = pathname.slice(defaultLocale.length + 1) || '/';
    return NextResponse.redirect(new URL(`${rest}${search}`, request.url), 308);
  }
  const locale = locales.includes(first) ? first : defaultLocale;
  const rest = locales.includes(first) ? pathname.slice(first.length + 1) : pathname === '/' ? '' : pathname;

  // Members-only content: a request with a member's cookie is rendered for that visitor (uncached) in place of
  // the shared, cached page. The cookie is only looked for here; the route checks it.
  if (memberArea() && request.cookies.has(MEMBER_COOKIE) && !OWN_ROUTES.test(rest)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${locale}/${MEMBER_VIEW}${rest}`;
    const response = NextResponse.rewrite(url);
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  }

  if (locales.includes(first)) return NextResponse.next();

  const url = request.nextUrl.clone();
  url.pathname = `/${defaultLocale}${pathname === '/' ? '' : pathname}`;
  return NextResponse.rewrite(url);
}

const MEMBER_COOKIE = 'lw_member';
const MEMBER_VIEW = 'members-view';
/** Routes that are not CMS content and render the same for everyone */
const OWN_ROUTES = /^\/(members|contact|forms|privacy|demo|shop)(\/|$)/;
const memberArea = () => !!process.env.LOOMWORK_VISITOR_SECRET && !!process.env.LOOMWORK_VISITOR_AUDIENCE;
function isMemberView(pathname: string, locales: string[]): boolean {
  const [, a, b] = pathname.split('/');
  return a === MEMBER_VIEW || (locales.includes(a ?? '') && b === MEMBER_VIEW);
}

export const config = {
  // Everything except API routes, Next.js assets and files with an extension (robots.txt, sitemaps, images…)
  matcher: ['/((?!api/|_next/|.*\\.[^/]+$).*)'],
};
