/**
 * Runs before every request:
 *  1. CMS redirects (Settings → Redirects). The active list is fetched once a
 *     minute and matched here, so most requests cost no API call; 410 answers "Gone".
 *  2. Preview: a valid signed cookie sets locals.preview.
 *  3. The site theme's attributes on <html> (set by the root layout load).
 *  4. Cache headers for pages: a CDN may keep published pages for a minute;
 *     preview responses are never cached.
 */
import type { Handle } from '@sveltejs/kit/hooks';
import { CONSENT_COOKIE, needsConsent } from '#lib/loomwork/analytics';
import { htmlAttributes } from '#lib/loomwork/theme-head';
import { PREVIEW_COOKIE, hasPreviewCookie, loomwork, siteConfig } from '#lib/server/loomwork';

const SKIP = /^\/(api|_app)\/|\.(?:js|css|map|ico|png|jpe?g|svg|webp|avif|woff2?|txt|xml|json)$/i;

export const handle: Handle = async ({ event, resolve }) => {
  const path = event.url.pathname;
  const page = !SKIP.test(path) && (event.request.method === 'GET' || event.request.method === 'HEAD');

  if (page) {
    const rule = await loomwork()
      .redirectFor(path)
      .catch(() => null);
    if (rule) {
      if (rule.status === 410 || !rule.to) {
        return new Response('<!doctype html><meta charset="utf-8"><title>Gone</title><p>This page has been removed. <a href="/">Go to the home page</a>.</p>', {
          status: 410,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      return new Response(null, { status: rule.status, headers: { location: rule.to + (rule.to.includes('?') ? '' : event.url.search) } });
    }
  }

  event.locals.preview = await hasPreviewCookie(event.cookies.get(PREVIEW_COOKIE));
  // The page load sets locals.lang to the content locale, and the root layout load locals.theme (spec 060: the
  // theme's variant attributes), before the <html> chunk is rendered.
  const response = await resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%lang%', event.locals.lang ?? 'en').replace('%lw.theme%', htmlAttributes(event.locals.theme?.attrs ?? {})),
  });

  if (page && !response.headers.has('cache-control')) {
    // With GA4 or GTM, a visitor who accepted cookies gets their scripts in the HTML: never share that copy.
    // A form's result after a submit without JavaScript (lw_form_<key>, scoped to its page) is personal too.
    const personal = (needsConsent(siteConfig().analytics) && !!event.cookies.get(CONSENT_COOKIE)) || /(?:^|;\s*)lw_form_/.test(event.request.headers.get('cookie') ?? '');
    response.headers.set('cache-control', event.locals.preview || personal ? 'private, no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  }
  if (event.locals.preview) response.headers.set('x-robots-tag', 'noindex');
  return response;
};
