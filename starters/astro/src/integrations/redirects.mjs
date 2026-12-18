// @ts-check
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

/**
 * Redirects for static hosting. Loomwork manages redirects (GET /v2/seo/redirects/); a
 * static site can't look them up per request, so after the build this writes them to
 * dist/_redirects, the format Netlify and Cloudflare Pages read (wildcards become :splat).
 * With the Node adapter, src/middleware.ts applies them per request instead.
 *
 * @param {{ apiUrl?: string, token?: string }} options
 * @returns {import('astro').AstroIntegration}
 */
export function loomworkRedirects({ apiUrl, token }) {
  return {
    name: 'loomwork-redirects',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        if (!apiUrl || !token) return;
        try {
          const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/v2/seo/redirects/`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          /** @type {{ data: Array<{ from: string, to: string, status: number }> }} */
          const { data } = await res.json();
          await writeFile(new URL('_redirects', dir), toRedirectsFile(data));
          logger.info(`wrote ${data.length} redirects to ${fileURLToPath(new URL('_redirects', dir))}`);
        } catch (error) {
          logger.warn(`redirects not written: ${error}`);
        }
      },
    },
  };
}

/** @param {Array<{ from: string, to: string, status: number }>} redirects */
export function toRedirectsFile(redirects) {
  return (
    redirects
      .map((r) =>
        // Static hosts can't answer 410 Gone from this file; the path then simply 404s.
        r.status === 410 || !r.to ? `# ${r.from} (410 Gone)` : `${r.from} ${r.to.replace('*', ':splat')} ${r.status}`
      )
      .join('\n') + '\n'
  );
}
