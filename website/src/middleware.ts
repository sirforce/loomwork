import { defineMiddleware } from 'astro:middleware';
import { CmsUnavailableError } from './lib/cms/cache';
import { unavailablePage } from './lib/cms/unavailable';
import { getRedirects } from './lib/cms';
import { matchRedirect } from './lib/loomwork/site';
import { ogResponse } from './lib/og-response';

/**
 * Server-rendered requests:
 * - share images for CMS pages (/og/<key>.png), which no route can match (the 404 page is rendered on request so
 *   this runs for unmatched URLs too);
 * - pages always end with a slash (301 from /features to /features/); API routes and files don't;
 * - the redirects managed in Loomwork (cached like all content);
 * - a loud 503 page when a page needs the CMS, the CMS can't be reached and there is no cached copy yet.
 */
const hasExtension = (path: string) => /\.[a-z0-9]+$/i.test(path);

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const path = context.url.pathname;
  const og = /^\/og\/([a-z0-9][a-z0-9/-]*)\.png$/.exec(path);
  if (og) {
    try {
      return await ogResponse(og[1]!);
    } catch (e) {
      if (e instanceof CmsUnavailableError) return new Response('CMS unavailable', { status: 503 });
      throw e;
    }
  }

  const page = !path.startsWith('/api/') && !path.startsWith('/_') && !hasExtension(path);
  if (page && !path.endsWith('/') && (context.request.method === 'GET' || context.request.method === 'HEAD')) {
    return context.redirect(`${path}/${context.url.search}`, 301);
  }
  if (page) {
    const match = matchRedirect(await getRedirects(), path);
    if (match && (match.status === 410 || !match.to)) return new Response('Gone', { status: 410 });
    if (match?.to && match.to !== path) return context.redirect(match.to + (match.to.includes('?') ? '' : context.url.search), match.status as 301);
  }
  try {
    return await next();
  } catch (e) {
    if (e instanceof CmsUnavailableError) return unavailablePage(e);
    throw e;
  }
});
