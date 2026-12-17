/**
 * `test` with one rule for every page: only the local stack and Cloudflare's Turnstile (loaded by the widget)
 * are fetched. Everything else (Spotify, Mixcloud, fonts, analytics) is blocked, so the suite never calls
 * third-party sites. Blocked hosts are noted as annotations.
 */
import { test as base, expect } from '@playwright/test';
import { isLocalUrl } from './sites';

export const ALLOWED_EXTERNAL = [/^https:\/\/challenges\.cloudflare\.com\//];

export const test = base.extend<{ blockExternal: void }>({
  blockExternal: [
    async ({ context }, use, info) => {
      const blocked = new Set<string>();
      await context.route('**/*', (route) => {
        const url = route.request().url();
        if (isLocalUrl(url) || url.startsWith('data:') || url.startsWith('blob:') || ALLOWED_EXTERNAL.some((r) => r.test(url))) return route.continue();
        try {
          blocked.add(new URL(url).host);
        } catch {
          /* ignore */
        }
        return route.abort('blockedbyclient');
      });
      await use();
      if (blocked.size) info.annotations.push({ type: 'blocked-external', description: [...blocked].sort().join(', ') });
    },
    { auto: true },
  ],
});

export { expect };
