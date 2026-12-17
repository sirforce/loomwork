import { redirect } from '@sveltejs/kit';
import { PREVIEW_COOKIE } from '#lib/server/loomwork';
import { safeRedirectPath } from '#lib/loomwork/security';

/** Leave preview: clears the cookie and returns to the page. */
export const GET = ({ url, cookies }) => {
  cookies.delete(PREVIEW_COOKIE, { path: '/' });
  redirect(307, safeRedirectPath(url.searchParams.get('path')));
};
