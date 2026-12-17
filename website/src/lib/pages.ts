/**
 * Pages whose text lives in code rather than the CMS (the changelog, privacy, 404 and the docs index share image),
 * and where every page's share image is. Marketing pages take their titles and descriptions from the CMS.
 */
export interface PageMeta {
  path: string;
  title: string;
  description: string;
  eyebrow: string;
}

export const PAGES = {
  changelog: {
    path: '/changelog/',
    title: 'Changelog',
    description: 'Every change to Loomwork, grouped by specification: added, changed, fixed and security, built from CHANGELOG.md in the repository.',
    eyebrow: 'Changelog',
  },
  privacy: {
    path: '/privacy/',
    title: 'Privacy',
    description: 'What loomwork.link collects about visitors, and why: cookieless analytics, messages you send with a form, and nothing sold or shared.',
    eyebrow: 'Privacy',
  },
  notFound: {
    path: '/404/',
    title: 'Page not found',
    description: 'The page you were looking for is not here. Try the docs, the blog or the home page.',
    eyebrow: '404',
  },
  docs: {
    path: '/docs/',
    title: 'Developer guide',
    description: 'How to run Loomwork, model content, deliver it to any framework, and operate it in production.',
    eyebrow: 'Developer guide',
  },
} satisfies Record<string, PageMeta>;

/** The share image path for a page path: "/" → /og/home.png, "/docs/" → /og/docs/index.png, "/docs/x/" → /og/docs/x.png */
export function ogImagePath(path: string): string {
  if (path === '/docs/') return '/og/docs/index.png';
  const key = path.replace(/^\/|\/$/g, '') || 'home';
  return `/og/${key}.png`;
}
