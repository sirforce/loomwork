import { getText } from './cms';

/** Pass a text endpoint of the API through (robots.txt, sitemaps, llms.txt), keeping its content type. */
export async function proxyText(path: string, fallbackType: string): Promise<Response> {
  let res: Response;
  try {
    res = await getText(path);
  } catch {
    return new Response('The content API is unavailable', { status: 503, headers: { 'retry-after': '30' } });
  }
  if (!res.ok) return new Response('Not found', { status: res.status === 404 ? 404 : 502 });
  return new Response(await res.text(), {
    headers: {
      'content-type': res.headers.get('content-type') ?? fallbackType,
      'cache-control': 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
