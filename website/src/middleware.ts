import { defineMiddleware } from 'astro:middleware';
import { CmsUnavailableError } from './lib/cms/cache';
import { unavailablePage } from './lib/cms/unavailable';
import { getRedirects } from './lib/cms';
import { matchRedirect } from './lib/loomwork/site';
import { ogResponse } from './lib/og-response';
import { safeReturnPath } from './lib/safe-url';
import { securityHeaders } from './lib/security-headers';
import { SITE } from './lib/site';

/**
 * Server-rendered requests:
 * - share images for CMS pages (/og/<key>.png), which no route can match (the 404 page is rendered on request so
 *   this runs for unmatched URLs too);
 * - pages always end with a slash (301 from /features to /features/); API routes and files don't;
 * - the redirects managed in Loomwork (cached like all content), only to same-origin paths;
 * - security headers on every response (M6);
 * - a loud 503 page when a page needs the CMS, the CMS can't be reached and there is no cached copy yet.
 */
const hasExtension = (path: string) => /\.[a-z0-9]+$/i.test(path);

function withHeaders(response: Response): Response {
  const headers = securityHeaders({
    production: import.meta.env.PROD,
    turnstile: Boolean(typeof process !== 'undefined' && process.env?.TURNSTILE_SITE_KEY),
    posthogHost: typeof process !== 'undefined' ? process.env?.POSTHOG_HOST : undefined,
  });
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) {
    const res = await next();
    return withHeaders(res);
  }
  const path = context.url.pathname;
  const og = /^\/og\/([a-z0-9][a-z0-9/-]*)\.png$/.exec(path);
  if (og) {
    try {
      return withHeaders(await ogResponse(og[1]!));
    } catch (e) {
      if (e instanceof CmsUnavailableError) return withHeaders(new Response('CMS unavailable', { status: 503 }));
      throw e;
    }
  }

  const page = !path.startsWith('/api/') && !path.startsWith('/_') && !hasExtension(path);
  if (page && !path.endsWith('/') && (context.request.method === 'GET' || context.request.method === 'HEAD')) {
    return withHeaders(context.redirect(`${path}/${context.url.search}`, 301));
  }
  if (page) {
    const match = matchRedirect(await getRedirects(), path);
    if (match && (match.status === 410 || !match.to)) return withHeaders(new Response('Gone', { status: 410 }));
    if (match?.to && match.to !== path) {
      const to = safeReturnPath(match.to, SITE.url);
      if (to === '/') return withHeaders(await next());
      return withHeaders(context.redirect(to + (to.includes('?') ? '' : context.url.search), match.status as 301));
    }
  }
  try {
    return withHeaders(await next());
  } catch (e) {
    if (e instanceof CmsUnavailableError) return withHeaders(unavailablePage(e));
    throw e;
  }
});
