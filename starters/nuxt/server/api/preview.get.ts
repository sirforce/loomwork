import { PREVIEW_COOKIE, createPreviewToken, safeEqual, safeRedirectPath } from '../../shared/loomwork/security';

/**
 * Enter preview: /api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/journal/my-draft
 * Sets a signed, httpOnly cookie for an hour; while it is set, pages are fetched
 * with the write key (server-side) and include drafts.
 */
export default defineEventHandler(async (event) => {
  const { previewSecret, previewToken } = loomworkSettings();
  const query = getQuery(event);
  if (!previewSecret || !previewToken) throw createError({ statusCode: 404, statusMessage: 'Preview is not configured' });
  if (typeof query.secret !== 'string' || !safeEqual(query.secret, previewSecret)) {
    throw createError({ statusCode: 401, statusMessage: 'Invalid preview secret' });
  }
  setCookie(event, PREVIEW_COOKIE, await createPreviewToken(previewSecret), {
    httpOnly: true,
    sameSite: 'lax',
    secure: !import.meta.dev && getRequestProtocol(event) === 'https',
    path: '/',
    maxAge: 60 * 60,
  });
  return sendRedirect(event, safeRedirectPath(typeof query.path === 'string' ? query.path : (query.slug as string | undefined)), 307);
});
