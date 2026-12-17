import 'server-only';
import { formsClient, getCollection, getIndex, getPage, getPost, getPosts, isPreview } from './cms';
import { config } from './config';
import { buildPageModel, type DataSource, type PageModel } from './loomwork/page-model';
import { resolveRoute } from './loomwork/routing';
import { withNoindex } from './loomwork/seo';
import { applyDemo } from './loomwork/demo';
import { CONTACT_FORM, loadForm, type SiteForm } from './loomwork/forms';

const ds: DataSource = {
  page: getPage,
  post: getPost,
  posts: getPosts,
  collection: getCollection,
};

/** The page model for a content URL (`lang` and path segments as Next passes them), or null for a 404. */
export async function loadContent(lang: string, path: string[] = []): Promise<PageModel | null> {
  const index = await getIndex();
  if (!index.locales.includes(lang)) return null;
  const requestPath = `${lang === index.defaultLocale ? '' : `/${lang}`}/${path.map(decodeURIComponent).join('/')}`;
  const route = resolveRoute(index, requestPath);
  if (!route) return null;
  let model = await buildPageModel(index, route, ds);
  if (model && config.demo) model = applyDemo(model, index, config.demoLinks);
  if (model && (await isPreview())) model.seo = withNoindex(model.seo);
  return model;
}

/** The contact form for contact pages. */
export const formFor = (model: PageModel): Promise<SiteForm | null> =>
  model.view === 'contact' ? loadForm(formsClient(), CONTACT_FORM) : Promise.resolve(null);
