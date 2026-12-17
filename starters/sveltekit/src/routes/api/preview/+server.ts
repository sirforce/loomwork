/**
 * Enter preview: /api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/journal/my-draft
 * Sets a signed, httpOnly cookie for an hour; while it is set, pages are fetched
 * with the write key (server-side) and include drafts.
 */
import { error, redirect } from '@sveltejs/kit';
import { PREVIEW_COOKIE, settings } from '#lib/server/loomwork';
import { createPreviewToken, safeEqual, safeRedirectPath } from '#lib/loomwork/security';

export const GET = async ({ url, cookies }) => {
  const { previewSecret, previewToken } = settings();
  if (!previewSecret || !previewToken) error(404, 'Preview is not configured');
  const secret = url.searchParams.get('secret');
  if (!secret || !safeEqual(secret, previewSecret)) error(401, 'Invalid preview secret');
  cookies.set(PREVIEW_COOKIE, await createPreviewToken(previewSecret), {
    httpOnly: true,
    sameSite: 'lax',
    secure: url.protocol === 'https:',
    path: '/',
    maxAge: 60 * 60,
  });
  redirect(307, safeRedirectPath(url.searchParams.get('path') ?? url.searchParams.get('slug')));
};
