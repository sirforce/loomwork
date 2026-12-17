import { PREVIEW_COOKIE, safeRedirectPath } from '../../shared/loomwork/security';

/** Leave preview: clears the cookie and returns to the page. */
export default defineEventHandler((event) => {
  deleteCookie(event, PREVIEW_COOKIE, { path: '/' });
  const path = getQuery(event).path;
  return sendRedirect(event, safeRedirectPath(typeof path === 'string' ? path : '/'), 307);
});
