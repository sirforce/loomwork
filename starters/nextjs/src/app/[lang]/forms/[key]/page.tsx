import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { SiteShell } from '@/components/PageRenderer';
import { FormPanel } from '@/components/Views';
import { formsClient, getIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import { toMetadata } from '@/lib/metadata';
import { FORM_KEY, loadForm } from '@/lib/loomwork/forms';
import { readFlash } from '@/lib/loomwork/form-native';
import { FORMS_BASE, siteChrome, siteSeo } from '@/lib/loomwork/site-pages';

/**
 * /forms/<key>: any published CMS form (quote requests, surveys, registrations…). Also where a form submitted without
 * JavaScript lands (from any page): the signed result cookie gives the errors and values, the next step or the ending.
 */
export const dynamic = 'force-dynamic';

type Params = { lang: string; key: string };

async function load(params: Promise<Params>) {
  const { lang, key } = await params;
  if (!FORM_KEY.test(key)) return null;
  const index = await getIndex();
  if (lang !== index.defaultLocale) return null;
  const form = await loadForm(formsClient(), key).catch(() => null);
  return form ? { index, form, path: `${FORMS_BASE}/${key}` } : null;
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const data = await load(params);
  return data ? toMetadata(siteSeo(data.index, { title: data.form.name, path: data.path, demo: config.demo })) : {};
}

export default async function FormRoute({ params }: { params: Promise<Params> }) {
  const data = await load(params);
  if (!data) notFound();
  const { index, form, path } = data;
  const jar = await cookies();
  const flash = await readFlash(config.readToken, form.key, (name) => jar.get(name)?.value);
  return (
    <SiteShell chrome={siteChrome(index, path, config.demo, config.demoLinks)} seo={siteSeo(index, { title: form.name, path, demo: config.demo })}>
      <div className="container container--narrow section">
        <h1>{form.name}</h1>
        <FormPanel form={form} demo={config.demo} siteName={index.name} flash={flash} />
      </div>
    </SiteShell>
  );
}
