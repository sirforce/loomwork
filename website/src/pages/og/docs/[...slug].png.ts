import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { renderOgImage } from '../../../lib/og';
import { PAGES } from '../../../lib/pages';

/** Share images for the developer guide, built at build time: /og/docs/<page>.png (the index is /og/docs/index.png). */
export const prerender = true;

export const getStaticPaths = (async () =>
  (await getCollection('docs')).map((d) => ({
    params: { slug: d.id },
    props: d.id === 'index' ? { eyebrow: PAGES.docs.eyebrow, title: PAGES.docs.title, description: PAGES.docs.description } : { eyebrow: 'Developer guide', title: d.data.title, description: d.data.description },
  }))) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) =>
  new Response(new Uint8Array(await renderOgImage(props as { eyebrow: string; title: string; description?: string })), { headers: { 'Content-Type': 'image/png' } });
