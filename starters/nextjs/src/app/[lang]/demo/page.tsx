import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/PageRenderer';
import { SiteDoc } from '@/components/SiteDoc';
import { getIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import { toMetadata } from '@/lib/metadata';
import { DEMO_PATH } from '@/lib/loomwork/demo';
import { demoDoc } from '@/lib/loomwork/privacy';
import { siteChrome, siteSeo } from '@/lib/loomwork/site-pages';

/** /demo: where buy, book and sign-up buttons lead on demo sites. Not indexed. */
export const revalidate = 3600;

export async function generateMetadata(): Promise<Metadata> {
  const index = await getIndex();
  return toMetadata(siteSeo(index, { title: 'This is a demo site', path: DEMO_PATH, demo: config.demo, noindex: true }));
}

export default async function DemoRoute({ params }: { params: Promise<{ lang: string }> }) {
  const index = await getIndex();
  if ((await params).lang !== index.defaultLocale) notFound();
  return (
    <SiteShell chrome={siteChrome(index, DEMO_PATH, config.demo, config.demoLinks)} seo={siteSeo(index, { title: 'This is a demo site', path: DEMO_PATH, demo: config.demo, noindex: true })}>
      <SiteDoc doc={demoDoc(index.name)}>
        <p>
          <a className="button button--primary" href="/">
            Back to the home page
          </a>
        </p>
      </SiteDoc>
    </SiteShell>
  );
}
