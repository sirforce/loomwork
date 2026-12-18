import type { APIRoute } from 'astro';
import { PREVIEW_COOKIE, siteUrl } from '@/lib/cms';
import { safeRedirectPath } from '@/lib/loomwork/urls';

/** Turn preview off. */
export const GET: APIRoute = ({ url, cookies, redirect }) => {
  cookies.delete(PREVIEW_COOKIE, { path: '/' });
  const path = url.searchParams.get('path') ?? '/';
  return redirect(safeRedirectPath(path, siteUrl), 307);
};
