/**
 * The site's theme (spec 060) for the page head: <html> attributes, the token stylesheet, font preloads and
 * colours (shared/loomwork/theme-head.ts). Read by app.vue (in-process during SSR). Drafts with a preview cookie.
 * No theme, or the API unreachable → nothing, and the stylesheet's own look.
 */
import { NO_THEME, themeHead } from '../../shared/loomwork/theme-head';

export default defineEventHandler(async (event) => {
  const preview = await isPreview(event);
  setResponseHeader(event, 'cache-control', preview ? 'private, no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  try {
    const site = (await useLoomwork().site(preview)) as { theme?: unknown };
    return themeHead(site.theme, { development: !!import.meta.dev });
  } catch {
    return NO_THEME;
  }
});
