/**
 * A content route's page model and form: what the catch-all `[...path].astro` renders. Shared with the shop route,
 * which renders the content at /shop when the CMS has no commerce catalog.
 */
import { dataSource, demo, demoLinks, formsClient, getIndex } from './cms';
import { applyDemo } from './loomwork/demo';
import { CONTACT_FORM, fallbackForm, loadForm, type SiteForm } from './loomwork/forms';
import { buildPageModel, type PageModel } from './loomwork/page-model';
import { resolveRoute } from './loomwork/routing';
import { isSitePath } from './loomwork/site-pages';
import { withNoindex } from './loomwork/seo';
import { SHOP_PATH } from './loomwork/commerce';

/** /shop and everything under it (default locale): the shop route's URLs. */
export const isShopPath = (path: string) => path === SHOP_PATH || path.startsWith(`${SHOP_PATH}/`);

export interface ContentPage {
  model: PageModel;
  form: SiteForm | null;
}

/** The page model at `path` (with demo notices and, in preview, noindex), or null for a 404. */
export async function loadContentPage(path: string, preview = false): Promise<ContentPage | null> {
  const index = await getIndex(preview);
  const route = resolveRoute(index, path);
  const built = route && !isSitePath(path) ? await buildPageModel(index, route, dataSource(preview)) : null;
  if (!built) return null;
  const model = demo ? applyDemo(built, index, demoLinks) : built;
  const form = model.view === 'contact' ? await loadForm(formsClient(), CONTACT_FORM).catch(() => fallbackForm()) : null;
  if (preview) model.seo = withNoindex(model.seo);
  return { model, form };
}
