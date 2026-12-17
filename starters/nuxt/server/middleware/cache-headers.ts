import { CONSENT_COOKIE, needsConsent } from '../../shared/loomwork/analytics';

/**
 * Cache headers for rendered pages: a CDN may keep published pages for a minute
 * and serve them stale while it refetches; preview requests are never cached.
 */
export default defineEventHandler(async (event) => {
  if (event.method !== 'GET') return;
  const path = event.path.split('?')[0] ?? '/';
  if (/^\/(api|_nuxt|__nuxt)\//.test(path) || /\.\w+$/.test(path)) return;
  const preview = await isPreview(event);
  // With GA4 or GTM, a visitor who accepted cookies gets their scripts in the HTML: never share that copy.
  // A form's result after a submit without JavaScript (lw_form_<key>, scoped to its page) is personal too.
  const personal = (needsConsent(siteConfig().analytics) && !!getCookie(event, CONSENT_COOKIE)) || Object.keys(parseCookies(event)).some((k) => k.startsWith('lw_form_'));
  setResponseHeader(event, 'cache-control', preview || personal ? 'private, no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  if (preview) setResponseHeader(event, 'x-robots-tag', 'noindex');
});
