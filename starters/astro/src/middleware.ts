import { defineMiddleware } from 'astro:middleware';
import { LOOMWORK_API_INTERNAL_URL, LOOMWORK_API_URL, LOOMWORK_READ_TOKEN } from 'astro:env/server';
import type { Redirect } from '@loomwork-cms/client';
import { matchRedirect } from '@/lib/loomwork/site';
import { securityHeaders } from '@/lib/loomwork/security';
import { safeRedirectPath, safeUrl } from '@/lib/loomwork/urls';
import { siteUrl } from '@/lib/cms';

/**
 * Server mode: apply the redirects managed in Loomwork per request (the list is cached in
 * memory for a minute). Static builds write them to dist/_redirects instead.
 * Also attaches baseline security headers on every response.
 */
let cached: { at: number; list: Redirect[] } | null = null;

async function redirects(): Promise<Redirect[]> {
  if (cached && Date.now() - cached.at < 60_000) return cached.list;
  try {
    const res = await fetch(`${(LOOMWORK_API_INTERNAL_URL || LOOMWORK_API_URL).replace(/\/+$/, '')}/v2/seo/redirects/`, {
      headers: { Authorization: `Bearer ${LOOMWORK_READ_TOKEN}` },
    });
    const list = res.ok ? ((await res.json()) as { data: Redirect[] }).data : cached?.list ?? [];
    cached = { at: Date.now(), list };
  } catch {
    cached = { at: Date.now(), list: cached?.list ?? [] };
  }
  return cached.list;
}

function applySecurity(response: Response): Response {
  const headers = securityHeaders({
    production: import.meta.env.PROD,
    adminOrigin: process.env.LOOMWORK_ADMIN_ORIGIN ?? process.env.ADMIN_PUBLIC_URL ?? null,
    csp: {
      frameSrc: ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://challenges.cloudflare.com'],
      connectSrc: ["'self'", LOOMWORK_API_URL.replace(/\/+$/, ''), 'https://challenges.cloudflare.com'],
      // No script-src: Astro/Next-style inline bootstraps and analytics would break without nonces.
    },
  });
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered || /\.[a-z0-9]+$/i.test(context.url.pathname) || context.url.pathname.startsWith('/_')) {
    return applySecurity(await next());
  }
  const match = matchRedirect(await redirects(), context.url.pathname);
  if (!match) return applySecurity(await next());
  if (match.status === 410 || !match.to) return applySecurity(new Response('Gone', { status: 410 }));
  // Relative targets only (or same-origin absolute); refuse open redirects from CMS-managed rules.
  const to = match.to.startsWith('/')
    ? safeRedirectPath(match.to + (match.to.includes('?') ? '' : context.url.search), siteUrl, '')
    : safeUrl(match.to);
  if (!to || to === '#') return applySecurity(new Response('Gone', { status: 410 }));
  return applySecurity(context.redirect(to, match.status));
});
