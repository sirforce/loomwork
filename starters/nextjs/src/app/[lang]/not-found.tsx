import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteShell } from '@/components/PageRenderer';
import { getIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import type { Chrome } from '@/lib/loomwork/page-model';
import { siteChrome } from '@/lib/loomwork/site-pages';

const TITLE = 'Page not found';

/**
 * "Page not found | <site>". Next.js answers `notFound()` with status 404, `noindex` and a document whose head holds
 * this title; the body below is rendered by the browser (the framework sends an empty shell for a not-found thrown by
 * a matched route).
 */
export async function generateMetadata(): Promise<Metadata> {
  try {
    return { title: `${TITLE} | ${(await getIndex()).name}` };
  } catch {
    return { title: TITLE };
  }
}

/**
 * 404 inside the site chrome (nav, demo bar, badge) with a link home. It reads the index the request already
 * loaded (`getIndex` is memoised per request), not a second copy.
 */
export default async function NotFound() {
  let shell: Chrome = {
    name: 'Home',
    logo: null,
    summary: null,
    homeHref: '/',
    nav: [],
    collections: [],
    languages: [],
    locale: 'en',
    path: '/',
    ...(config.demo && { demo: true, moreDemos: config.demoLinks }),
  };
  try {
    const index = await getIndex();
    shell = siteChrome(index, '/', config.demo, config.demoLinks);
  } catch {
    /* API unreachable: bare chrome still links home */
  }

  return (
    <SiteShell chrome={shell}>
      <div className="container section not-found">
        <h1>{TITLE}</h1>
        <p>The page you’re looking for doesn’t exist or has moved.</p>
        <p>
          <Link className="button button--primary" href={shell.homeHref}>
            Go to the home page
          </Link>
        </p>
      </div>
    </SiteShell>
  );
}
