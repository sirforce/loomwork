import { renderOgImage } from './og';
import { shareCard } from './share-cards';

/**
 * Share images for the server-rendered pages (1200×630 PNG at /og/<key>.png), drawn on request from the page's
 * current title and description in the CMS and kept in memory per text, so an edited title gets a new image after
 * revalidation. Served from the middleware: Astro routes with a dynamic file name would require a trailing slash.
 * Docs and the changelog have prerendered images (pages/og/docs, pages/og/changelog.png.ts).
 */
const rendered = new Map<string, Promise<Buffer>>();

export async function ogResponse(key: string): Promise<Response> {
  const card = await shareCard(key);
  if (!card) return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
  const id = JSON.stringify(card);
  let png = rendered.get(id);
  if (!png) {
    if (rendered.size > 500) rendered.clear();
    png = renderOgImage(card);
    rendered.set(id, png);
    png.catch(() => rendered.delete(id));
  }
  return new Response(new Uint8Array(await png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' } });
}
