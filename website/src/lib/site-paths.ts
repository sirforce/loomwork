/**
 * Every indexable URL of the site, for the sitemap: marketing routes, quick starts, posts, docs and static pages,
 * with each page's main images and videos (spec 063): the CMS images in its fields and, on /demos/, the demo
 * captures in public/images.
 */
import { getCollection } from 'astro:content';
import { CMS_ROUTES, QUICK_START_TYPE, STATIC_ROUTES, postPath, quickStartPath } from './routes';
import { loadDemos, loadPosts, sectionData } from './cms/site';
import { getPage, getPages } from './cms/index';
import { pageView, type PageLike, type Pic } from './cms/model';
import { demoShot } from './demos';
import { docsHref } from './site';
import { fieldImages, fieldVideos, type SitemapEntry, type SitemapImage } from './sitemap';
import { pageVideos, sitemapVideos } from './videos';

const picImages = (pic: Pic | null): SitemapImage[] =>
  pic ? [{ loc: pic.light, title: pic.alt || null }, ...(pic.dark ? [{ loc: pic.dark, title: pic.alt || null }] : [])] : [];

/** A CMS page's images and videos; none when the page can't be loaded (the sitemap still lists the URL). */
async function pageMedia(raw: PageLike | null, extra: SitemapImage[] = []): Promise<Pick<SitemapEntry, 'images' | 'videos'>> {
  if (!raw) return { images: fieldImages({}, extra), videos: [] };
  const view = pageView(raw);
  // Videos in the page's own fields, and the product videos its sections show (video sections, lists, features)
  const shown = await sectionData(view.sections)
    .then((data) => sitemapVideos(pageVideos(view.sections, data)))
    .catch(() => []);
  const videos = [...fieldVideos(raw.fields), ...shown].filter((v, i, all) => all.findIndex((x) => x.content_loc === v.content_loc) === i);
  return { images: fieldImages(raw.fields, [...picImages(view.hero), ...extra]), videos };
}

async function routeEntry(path: string, route: { type: string; slug: string }): Promise<SitemapEntry> {
  const raw = (await getPage(route.type, route.slug).catch(() => null)) as PageLike | null;
  const extra = path === '/demos/' ? (await loadDemos().catch(() => [])).flatMap((d) => picImages(demoShot(d))) : [];
  return { path, ...(await pageMedia(raw, extra)) };
}

export async function sitePaths(): Promise<SitemapEntry[]> {
  const [posts, starts, docs, routes] = await Promise.all([
    loadPosts(),
    getPages(QUICK_START_TYPE),
    getCollection('docs'),
    Promise.all(Object.entries(CMS_ROUTES).map(([path, route]) => routeEntry(path, route))),
  ]);
  const quickStarts = await Promise.all(
    starts.map(async (p) => {
      const raw = p as unknown as PageLike;
      return { path: quickStartPath(p.slug), lastmod: pageView(raw).updated, ...(await pageMedia(raw)) };
    })
  );
  return [
    ...routes,
    ...quickStarts,
    ...posts.map((p) => ({ path: postPath(p.slug), lastmod: p.updated, images: picImages(p.image) })),
    ...docs.map((d) => ({ path: docsHref(d.id), lastmod: d.data.updated ?? null })),
    ...STATIC_ROUTES.map((path) => ({ path })),
  ];
}
