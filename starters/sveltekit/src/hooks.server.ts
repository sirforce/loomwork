/**
 * Runs before every request:
 *  1. CMS redirects (Settings → Redirects). The active list is fetched once a
 *     minute and matched here, so most requests cost no API call; 410 answers "Gone".
 *  2. Preview: a valid signed cookie sets locals.preview.
 *  3. The site theme's attributes on <html> (set by the root layout load).
 *  4. Cache headers for pages: a CDN may keep published pages for a minute;
 *     preview responses are never cached.
 *  5. Baseline security headers (CSP with Admin frame-ancestors, nosniff, HSTS in production).
 */
import type { Handle } from '@sveltejs/kit/hooks';
import * as env from '$app/env/private';
import { CONSENT_COOKIE, needsConsent } from '#lib/loomwork/analytics';
import { securityHeaders } from '#lib/loomwork/security-headers';
import { htmlAttributes } from '#lib/loomwork/theme-head';
import { safeRedirectTarget } from '#lib/loomwork/url';
import { PREVIEW_COOKIE, hasPreviewCookie, loomwork, siteConfig } from '#lib/server/loomwork';

const SKIP = /^\/(api|_app)\/|\.(?:js|css|map|ico|png|jpe?g|svg|webp|avif|woff2?|txt|xml|json)$/i;

function applySecurity(response: Response) {
  const api = env.LOOMWORK_API_URL ?? '';
  const media = env.LOOMWORK_MEDIA_ORIGIN ?? '';
  const admin = env.LOOMWORK_ADMIN_ORIGIN || undefined;
  const headers = securityHeaders({
    adminOrigin: admin,
    connectHosts: [api, media].flatMap((u) => {
      try {
        return u ? [new URL(u).origin] : [];
      } catch {
        return [];
      }
    }),
    production: process.env.NODE_ENV === 'production',
  });
  for (const [k, v] of Object.entries(headers)) {
    if (k === 'Content-Security-Policy' && response.headers.has(k)) {
      // Kit already set a nonce-augmented CSP: only open framing for the Admin UI.
      if (admin) {
        try {
          const origin = new URL(admin).origin;
          const current = response.headers.get(k)!;
          response.headers.set(
            k,
            /frame-ancestors/i.test(current)
              ? current.replace(/frame-ancestors[^;]*/i, `frame-ancestors 'self' ${origin}`)
              : `${current}; frame-ancestors 'self' ${origin}`
          );
        } catch {
          /* ignore bad admin origin */
        }
      }
      continue;
    }
    if (!response.headers.has(k)) response.headers.set(k, v);
  }
  return response;
}

export const handle: Handle = async ({ event, resolve }) => {
  const path = event.url.pathname;
  const page = !SKIP.test(path) && (event.request.method === 'GET' || event.request.method === 'HEAD');

  if (page) {
    const rule = await loomwork()
      .redirectFor(path)
      .catch(() => null);
    if (rule) {
      if (rule.status === 410 || !rule.to) {
        return applySecurity(
          new Response('<!doctype html><meta charset="utf-8"><title>Gone</title><p>This page has been removed. <a href="/">Go to the home page</a>.</p>', {
            status: 410,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
        );
      }
      const hosts = (env.LOOMWORK_REDIRECT_HOSTS ?? '')
        .split(',')
        .map((h) => h.trim())
        .filter(Boolean);
      const to = safeRedirectTarget(rule.to, { hosts });
      if (to) {
        return applySecurity(
          new Response(null, { status: rule.status, headers: { location: to + (to.includes('?') ? '' : event.url.search) } })
        );
      }
    }
  }

  event.locals.preview = await hasPreviewCookie(event.cookies.get(PREVIEW_COOKIE));
  // The page load sets locals.lang to the content locale, and the root layout load locals.theme (spec 060: the
  // theme's variant attributes), before the <html> chunk is rendered.
  // Escape lang so a hostile locale string cannot break out of the attribute.
  const lang = (event.locals.lang ?? 'en').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 16) || 'en';
  const response = await resolve(event, {
    transformPageChunk: ({ html }) =>
      html.replace('%lang%', lang).replace('%lw.theme%', htmlAttributes(event.locals.theme?.attrs ?? {})),
  });

  if (page && !response.headers.has('cache-control')) {
    // With GA4 or GTM, a visitor who accepted cookies gets their scripts in the HTML: never share that copy.
    // A form's result after a submit without JavaScript (lw_form_<key>, scoped to its page) is personal too.
    const personal = (needsConsent(siteConfig().analytics) && !!event.cookies.get(CONSENT_COOKIE)) || /(?:^|;\s*)lw_form_/.test(event.request.headers.get('cookie') ?? '');
    response.headers.set('cache-control', event.locals.preview || personal ? 'private, no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  }
  if (event.locals.preview) response.headers.set('x-robots-tag', 'noindex');
  // Soft 404/410: the page load rendered chrome + a not-found body; rewrite the status without dropping the HTML.
  if (event.locals.httpStatus && event.locals.httpStatus !== response.status) {
    return applySecurity(new Response(response.body, { status: event.locals.httpStatus, headers: response.headers, statusText: response.statusText }));
  }
  return applySecurity(response);
};
