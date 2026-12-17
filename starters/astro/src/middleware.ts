import { defineMiddleware } from 'astro:middleware';
import { LOOMWORK_API_URL, LOOMWORK_READ_TOKEN } from 'astro:env/server';
import type { Redirect } from '@loomwork/client';
import { matchRedirect } from '@/lib/loomwork/site';

/**
 * Server mode: apply the redirects managed in Loomwork per request (the list is cached in
 * memory for a minute). Static builds write them to dist/_redirects instead.
 */
let cached: { at: number; list: Redirect[] } | null = null;

async function redirects(): Promise<Redirect[]> {
  if (cached && Date.now() - cached.at < 60_000) return cached.list;
  try {
    const res = await fetch(`${LOOMWORK_API_URL.replace(/\/+$/, '')}/v2/seo/redirects/?auth_token=${encodeURIComponent(LOOMWORK_READ_TOKEN)}`);
    const list = res.ok ? ((await res.json()) as { data: Redirect[] }).data : cached?.list ?? [];
    cached = { at: Date.now(), list };
  } catch {
    cached = { at: Date.now(), list: cached?.list ?? [] };
  }
  return cached.list;
}

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered || /\.[a-z0-9]+$/i.test(context.url.pathname) || context.url.pathname.startsWith('/_')) return next();
  const match = matchRedirect(await redirects(), context.url.pathname);
  if (!match) return next();
  if (match.status === 410 || !match.to) return new Response('Gone', { status: 410 });
  return context.redirect(match.to + (match.to.includes('?') ? '' : context.url.search), match.status);
});
