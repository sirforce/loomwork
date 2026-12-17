import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteShell, PageRenderer } from '@/components/PageRenderer';
import { FormPanel } from '@/components/Views';
import { formsClient, getCollection, getIndex, getPage, getPost, getPosts } from '@/lib/cms';
import { config } from '@/lib/config';
import { toMetadata } from '@/lib/metadata';
import { CONTACT_FORM, loadForm } from '@/lib/loomwork/forms';
import type { DataSource } from '@/lib/loomwork/page-model';
import { CONTACT_PATH } from '@/lib/loomwork/demo';
import { contactPageModel, siteChrome, siteSeo } from '@/lib/loomwork/site-pages';

/**
 * /contact: the CMS contact page (if the site has one) with the CMS form `contact`, or the built-in contact form
 * when the CMS has no such form. Submissions go through /api/forms/contact.
 */
export const revalidate = 3600;

const ds: DataSource = { page: getPage, post: getPost, posts: getPosts, collection: getCollection };

async function load(lang: string) {
  const index = await getIndex();
  if (!index.locales.includes(lang)) return null;
  const localized = lang !== index.defaultLocale;
  const [model, form] = await Promise.all([
    contactPageModel(index, ds, config.demo, localized ? `/${lang}${CONTACT_PATH}` : CONTACT_PATH, config.demoLinks),
    loadForm(formsClient(), CONTACT_FORM),
  ]);
  // translated contact pages exist only when the CMS has one
  if (localized && model?.view !== 'contact') return null;
  return { index, model, form };
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const data = await load((await params).lang);
  if (!data) return {};
  return toMetadata(data.model?.seo ?? siteSeo(data.index, { title: 'Contact', path: CONTACT_PATH, demo: config.demo }));
}

export default async function ContactRoute({ params }: { params: Promise<{ lang: string }> }) {
  const data = await load((await params).lang);
  if (!data) notFound();
  const { index, model, form } = data;
  if (model?.view === 'contact') return <PageRenderer model={model} form={form} />;
  const chrome = siteChrome(index, CONTACT_PATH, config.demo, config.demoLinks);
  return (
    <SiteShell chrome={chrome} seo={siteSeo(index, { title: 'Contact', path: CONTACT_PATH, demo: config.demo })}>
      <div className="container container--narrow section">
        <h1>Contact</h1>
        {form && <FormPanel form={form} heading="Send us a message" demo={config.demo} siteName={index.name} />}
      </div>
    </SiteShell>
  );
}
