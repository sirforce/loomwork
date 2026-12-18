import type { APIRoute } from 'astro';
import { checkPreviewSecret, PREVIEW_COOKIE, previewCookieValue, siteUrl } from '@/lib/cms';
import { safeRedirectPath } from '@/lib/loomwork/urls';

/**
 * Turn on preview: /api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about
 * Sets an httpOnly cookie (an HMAC, not the secret); pages then fetch drafts with the
 * write key on the server. Only available with a server adapter.
 */
export const GET: APIRoute = ({ url, cookies, redirect }) => {
  if (!checkPreviewSecret(url.searchParams.get('secret'))) return new Response('Invalid preview secret', { status: 401 });
  const path = url.searchParams.get('path') ?? url.searchParams.get('slug') ?? '/';
  // Prefer Secure when SITE_URL is https (TLS often terminates at a proxy; the request itself may be http).
  const secure = siteUrl.startsWith('https:') || url.protocol === 'https:';
  cookies.set(PREVIEW_COOKIE, previewCookieValue(), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure,
    maxAge: 60 * 60 * 8,
  });
  return redirect(safeRedirectPath(path, siteUrl), 307);
};
