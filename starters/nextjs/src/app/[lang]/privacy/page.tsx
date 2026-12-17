import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/PageRenderer';
import { SiteDoc } from '@/components/SiteDoc';
import { getIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import { toMetadata } from '@/lib/metadata';
import { analyticsConfig, siteConfig } from '@/lib/loomwork/analytics';
import { PRIVACY_PATH } from '@/lib/loomwork/demo';
import { privacyDoc } from '@/lib/loomwork/privacy';
import { siteChrome, siteSeo } from '@/lib/loomwork/site-pages';

/** /privacy: what the site collects, generated from the analytics providers and form settings that are on. */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const index = await getIndex();
  return toMetadata(siteSeo(index, { title: 'Privacy', path: PRIVACY_PATH, demo: config.demo, description: `What ${index.name} collects about visitors, and why.` }));
}

export default async function PrivacyRoute({ params }: { params: Promise<{ lang: string }> }) {
  const index = await getIndex();
  if ((await params).lang !== index.defaultLocale) notFound();
  const doc = privacyDoc({ siteName: index.name, demo: config.demo, analytics: analyticsConfig(process.env), turnstile: !!siteConfig(process.env).turnstileSiteKey, commerce: !!index.commerce });
  return (
    <SiteShell chrome={siteChrome(index, PRIVACY_PATH, config.demo, config.demoLinks)} seo={siteSeo(index, { title: 'Privacy', path: PRIVACY_PATH, demo: config.demo })}>
      <SiteDoc doc={doc} />
    </SiteShell>
  );
}
