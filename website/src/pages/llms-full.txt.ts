import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { DOCS_SIDEBAR, SITE, docsHref } from '../lib/site';

export const prerender = true;

/** Demote Markdown headings one level, leaving fenced code (e.g. shell comments) untouched. */
function demote(md: string): string {
  let fenced = false;
  return md
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      return !fenced && /^#{1,5} /.test(line) ? `#${line}` : line;
    })
    .join('\n');
}

/** The whole developer guide as one Markdown document. */
export const GET: APIRoute = async () => {
  const docs = new Map((await getCollection('docs')).map((d) => [d.id, d]));
  const parts = [`# Loomwork developer guide`, '', `> ${SITE.description}`, '', `Source: ${SITE.url}/docs/`, ''];
  for (const g of DOCS_SIDEBAR) {
    for (const id of g.items) {
      const d = docs.get(id);
      if (!d) continue;
      // Demote headings one level so each page nests under its own H1-equivalent.
      const body = demote(d.body ?? '');
      parts.push('---', '', `## ${d.data.title}`, '', `URL: ${SITE.url}${docsHref(id)}`, '', d.data.description, '', body.trim(), '');
    }
  }
  return new Response(parts.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
