/** The text on each server-rendered page's share image (/og/<key>.png, see ogImagePath in pages.ts). */
import { CMS_ROUTES } from './routes';
import { loadPost, loadQuickStart, loadRoute } from './cms/site';
import { PAGES } from './pages';

export interface ShareCard {
  eyebrow: string;
  title: string;
  description?: string;
}

export async function shareCard(key: string): Promise<ShareCard | null> {
  const path = key === 'home' ? '/' : `/${key}/`;
  const route = CMS_ROUTES[path];
  if (route) {
    const r = await loadRoute(path);
    return r ? { eyebrow: route.eyebrow, title: r.page.headline, description: r.page.description } : null;
  }
  const blog = /^blog\/([a-z0-9-]+)$/.exec(key);
  if (blog) {
    const post = await loadPost(blog[1]!);
    return post ? { eyebrow: 'Blog', title: post.title, description: post.description } : null;
  }
  const start = /^start\/([a-z0-9-]+)$/.exec(key);
  if (start) {
    const q = await loadQuickStart(start[1]!);
    return q ? { eyebrow: 'Quick start', title: q.headline, description: q.summary } : null;
  }
  const page = Object.values(PAGES).find((p) => p.path === path);
  return page ? { eyebrow: page.eyebrow, title: page.title, description: page.description } : null;
}
