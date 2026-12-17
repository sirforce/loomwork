/**
 * The view model for a path, used by the catch-all page (in-process during SSR,
 * over HTTP on client-side navigation). Drafts only with a valid preview cookie.
 * Adds the built-in pages (contact, privacy, demo, forms), the forms the page
 * renders, the shop (spec 057) and the demo notices when LOOMWORK_DEMO=true.
 */
import { resolvePage } from '../../shared/loomwork/site';
import { withNative } from '../../shared/loomwork/form-native';

export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const path = typeof query.path === 'string' ? query.path : '/';
  const page = Number(query.page ?? 1) || 1;
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  const config = siteConfig();
  const preview = await isPreview(event);
  setResponseHeader(event, 'cache-control', preview ? 'private, no-store' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
  const result = await resolvePage(path, {
    load: (p) => useLoomwork().load(p, { preview, page }),
    // /shop pages when the CMS has a commerce catalog (spec 057); otherwise the content at /shop renders
    shop: (p) => useLoomwork().shop(p, { demo: config.demo, query: { page: str(query.page), category: str(query.category), sku: str(query.sku) } }),
    getForm,
    config,
    siteUrl: loomworkSettings().siteUrl || undefined,
  });
  // Each form returns to its page without JavaScript; a signed cookie (forwarded during SSR) holds that submit's result.
  const native = await withNative(result.forms, path, loomworkSettings().readToken, (name) => getCookie(event, name));
  if (native.flash) setResponseHeader(event, 'cache-control', 'private, no-store');
  return { ...result, forms: native.forms };
});
