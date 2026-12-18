/**
 * Redirects managed in Loomwork (Settings → Redirects), applied before rendering.
 * The active list is fetched once a minute and matched here (exact rules, then
 * wildcards), so most requests cost no API call. A 410 rule answers "Gone".
 * Targets must be same-origin paths (or https hosts listed in LOOMWORK_REDIRECT_HOSTS).
 */
import { safeRedirectTarget } from '../../shared/loomwork/url';

const SKIP = /^\/(api|_nuxt|__nuxt|_ipx)\/|\.(?:js|css|map|ico|png|jpe?g|svg|webp|avif|woff2?|txt|xml)$/i;

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET' && event.method !== 'HEAD') return;
  const path = event.path.split('?')[0] ?? '/';
  if (SKIP.test(path)) return;
  let rule;
  try {
    rule = await useLoomwork().redirectFor(path);
  } catch {
    return;
  }
  if (!rule) return;
  if (rule.status === 410 || !rule.to) {
    setResponseStatus(event, 410, 'Gone');
    setResponseHeader(event, 'content-type', 'text/html; charset=utf-8');
    return '<!doctype html><meta charset="utf-8"><title>Gone</title><p>This page has been removed. <a href="/">Go to the home page</a>.</p>';
  }
  const hosts = (process.env.LOOMWORK_REDIRECT_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  const to = safeRedirectTarget(rule.to, { hosts, allowExternal: false });
  if (!to) return;
  const query = event.path.includes('?') ? event.path.slice(event.path.indexOf('?')) : '';
  return sendRedirect(event, to + (to.includes('?') ? '' : query), rule.status);
});
