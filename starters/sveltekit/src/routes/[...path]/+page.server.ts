/**
 * One route for the whole site. The loader resolves the path from content (url
 * patterns of page types, collections and posts) and returns a view model;
 * resolvePage adds the built-in pages (contact, privacy, demo, forms), the forms
 * the page renders, the shop (spec 057) and the demo notices. Runs on the server only, so the API
 * keys never reach the browser.
 */
import { error } from '@sveltejs/kit';
import { resolvePage, type ResolvedPage } from '#lib/loomwork/site';
import { withNative } from '#lib/loomwork/form-native';
import { getForm, loomwork, settings, siteConfig } from '#lib/server/loomwork';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, cookies }) => {
  let result: ResolvedPage;
  const config = siteConfig();
  const param = (k: string) => url.searchParams.get(k) ?? undefined;
  try {
    result = await resolvePage(url.pathname, {
      load: (p) => loomwork().load(p, { preview: locals.preview, page: Number(url.searchParams.get('page') ?? 1) || 1 }),
      // /shop pages when the CMS has a commerce catalog (spec 057); otherwise the content at /shop renders
      shop: (p) => loomwork().shop(p, { demo: config.demo, query: { page: param('page'), category: param('category'), sku: param('sku') } }),
      getForm,
      config,
      siteUrl: settings().siteUrl || undefined,
    });
  } catch (e) {
    console.error(e);
    error(502, 'The content API is not reachable');
  }
  locals.lang = result.chrome.locale;
  // Soft 404: keep the site chrome (nav, demo bar, badge). ContentView renders the not-found copy.
  // Throwing error(404) would replace the page with a bare +error.svelte and drop the header.
  if (result.view.kind === 'notfound') locals.httpStatus = 404;
  // each form returns here without JavaScript; a signed cookie holds that submit's result (hooks: never cached)
  const { forms } = await withNative(result.forms, url.pathname, settings().readToken, (name) => cookies.get(name));
  return { ...result, forms, query: Object.fromEntries(url.searchParams) };
};
