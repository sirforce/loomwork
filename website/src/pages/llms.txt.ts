import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { DOCS_SIDEBAR, SITE, docsHref } from '../lib/site';
import { loadDemos, loadPosts, loadQuickStarts } from '../lib/cms/site';

/** llms.txt (https://llmstxt.org): a summary, the docs, the quick starts, the live demos and the blog. */
export const GET: APIRoute = async () => {
  const docs = new Map((await getCollection('docs')).map((d) => [d.id, d]));
  const [posts, demos, starts] = await Promise.all([loadPosts(), loadDemos(), loadQuickStarts()]);
  const lines = [
    '# Loomwork',
    '',
    `> ${SITE.description}`,
    '',
    'Loomwork is open source and self-hosted: the server is AGPL-3.0, the clients and starters MIT. The CMS API (Fastify, PostgreSQL) serves pages, blog posts, collections, forms and media over REST; the Admin UI (Next.js) manages tenants, environments, users and content. The full developer guide as one Markdown file is at /llms-full.txt.',
    '',
  ];
  for (const g of DOCS_SIDEBAR) {
    lines.push(`## ${g.label}`, '');
    for (const id of g.items) {
      const d = docs.get(id);
      if (d) lines.push(`- [${d.data.title}](${SITE.url}${docsHref(id)}): ${d.data.description}`);
    }
    lines.push('');
  }
  if (starts.length) {
    lines.push('## Quick starts', '');
    for (const s of starts) lines.push(`- [${s.title}](${SITE.url}/start/${s.slug}/): ${s.description}`);
    lines.push('');
  }
  if (demos.length) {
    lines.push('## Live demos (fictional businesses)', '');
    for (const d of demos) lines.push(`- [${d.name}](${d.url})${d.framework ? ` (${d.framework.name})` : ''}: ${d.summary}`);
    lines.push('');
  }
  lines.push('## Optional', '');
  lines.push(`- [Source code](${SITE.repo}): AGPL-3.0 server, MIT clients and starters`);
  lines.push(`- [Sample content packages](${SITE.url}/samples/index.json): the demos and this website as importable Loomwork packages`);
  for (const p of posts) lines.push(`- [${p.title}](${SITE.url}${p.path}): ${p.description}`);
  lines.push('');
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
