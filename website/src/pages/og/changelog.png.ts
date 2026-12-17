import type { APIRoute } from 'astro';
import { renderOgImage } from '../../lib/og';
import { PAGES } from '../../lib/pages';

export const prerender = true;
export const GET: APIRoute = async () => new Response(new Uint8Array(await renderOgImage(PAGES.changelog)), { headers: { 'Content-Type': 'image/png' } });
