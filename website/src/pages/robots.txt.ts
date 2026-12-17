import type { APIRoute } from 'astro';
import { SITE } from '../lib/site';

export const prerender = true;
export const GET: APIRoute = () =>
  new Response(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      '',
      `Sitemap: ${SITE.url}/sitemap-index.xml`,
      '',
      '# Docs as Markdown for language models',
      `# ${SITE.url}/llms.txt`,
      `# ${SITE.url}/llms-full.txt`,
      '',
    ].join('\n'),
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
  );
