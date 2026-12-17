import type { APIRoute } from 'astro';
import { checkPreviewSecret, PREVIEW_COOKIE, previewCookieValue } from '@/lib/cms';

/**
 * Turn on preview: /api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about
 * Sets an httpOnly cookie (an HMAC, not the secret); pages then fetch drafts with the
 * write key on the server. Only available with a server adapter.
 */
export const GET: APIRoute = ({ url, cookies, redirect }) => {
  if (!checkPreviewSecret(url.searchParams.get('secret'))) return new Response('Invalid preview secret', { status: 401 });
  const path = url.searchParams.get('path') ?? url.searchParams.get('slug') ?? '/';
  cookies.set(PREVIEW_COOKIE, previewCookieValue(), { path: '/', httpOnly: true, sameSite: 'lax', secure: url.protocol === 'https:', maxAge: 60 * 60 * 8 });
  return redirect(path.startsWith('/') && !path.startsWith('//') ? path : '/', 307);
};
