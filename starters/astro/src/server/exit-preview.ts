import type { APIRoute } from 'astro';
import { PREVIEW_COOKIE } from '@/lib/cms';

/** Turn preview off. */
export const GET: APIRoute = ({ url, cookies, redirect }) => {
  cookies.delete(PREVIEW_COOKIE, { path: '/' });
  const path = url.searchParams.get('path') ?? '/';
  return redirect(path.startsWith('/') && !path.startsWith('//') ? path : '/', 307);
};
