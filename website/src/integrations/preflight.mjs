/**
 * Fails `astro build` loudly when LOOMWORK_API_URL is set but the CMS can't serve the site's home page (spec 052 §4).
 * Skipped, with a warning, when it isn't set: the pages render on request, and the server fails loudly instead.
 */
export function loomworkPreflight() {
  return {
    name: 'loomwork-preflight',
    hooks: {
      'astro:build:start': async ({ logger }) => {
        for (const file of ['.env.local', '.env']) {
          try {
            process.loadEnvFile(file);
          } catch {
            /* no such file */
          }
        }
        const { preflight } = await import('../lib/cms/preflight.ts');
        const r = await preflight({ apiUrl: process.env.LOOMWORK_API_URL ?? '', token: process.env.LOOMWORK_READ_TOKEN ?? '' });
        if (!r.ok) throw new Error(`[loomwork] ${r.message}`);
        if (r.skipped) logger.warn(r.message);
        else logger.info(r.message);
      },
    },
  };
}
