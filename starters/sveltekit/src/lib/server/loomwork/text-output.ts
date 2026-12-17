import { error } from '@sveltejs/kit';
import type { TextOutput } from './loader';
import { loomwork } from './index';

/** Proxy one of the API's text outputs, with the CMS base URL swapped for SITE_URL. */
export async function textResponse(output: TextOutput, type: string): Promise<Response> {
  const res = await loomwork().text(output);
  if (res.status !== 200) error(res.status === 404 ? 404 : 502, 'Not available');
  return new Response(res.body, {
    headers: { 'content-type': type, 'cache-control': 'public, max-age=300, stale-while-revalidate=3600' },
  });
}
