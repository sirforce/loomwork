import Link from 'next/link';
import { SiteShell } from '@/components/PageRenderer';
import { getPublishedIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import type { Chrome } from '@/lib/loomwork/page-model';
import { siteChrome } from '@/lib/loomwork/site-pages';

/** 404 inside the site chrome (nav, demo bar, badge) with a link home. */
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
    const index = await getPublishedIndex();
    shell = siteChrome(index, '/', config.demo, config.demoLinks);
  } catch {
    /* API unreachable: bare chrome still links home */
  }

  return (
    <SiteShell chrome={shell}>
      <div className="container section not-found">
        <h1>Page not found</h1>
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
