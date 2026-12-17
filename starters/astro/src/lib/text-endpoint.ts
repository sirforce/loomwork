import { getText } from './cms';

/** Pass a text endpoint of the API through (robots.txt, sitemaps, llms.txt). */
export async function textResponse(path: string): Promise<Response> {
  try {
    const { status, type, body } = await getText(path);
    if (status !== 200) return new Response('Not found', { status: status === 404 ? 404 : 502 });
    return new Response(body, { headers: { 'content-type': type } });
  } catch {
    return new Response('The content API is unavailable', { status: 503 });
  }
}
