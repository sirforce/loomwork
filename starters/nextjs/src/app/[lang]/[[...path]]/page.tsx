import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageRenderer } from '@/components/PageRenderer';
import { getAllPosts, getPublishedIndex } from '@/lib/cms';
import { config } from '@/lib/config';
import { formFor, loadContent } from '@/lib/content-route';
import { toMetadata } from '@/lib/metadata';
import { allRoutes } from '@/lib/loomwork/routing';
import { splitLocale } from '@/lib/loomwork/paths';
import { isSitePath } from '@/lib/loomwork/site-pages';
import { SHOP_PATH } from '@/lib/loomwork/commerce';

type Params = { lang: string; path?: string[] };

/**
 * ISR: every known route is prerendered at build time and refreshed in the background
 * after LOOMWORK_REVALIDATE seconds, or immediately by /api/revalidate. New content
 * gets rendered on its first request (dynamicParams). /shop has its own route (src/app/[lang]/shop), which renders
 * the commerce catalog when the CMS has one and the content at /shop otherwise.
 */
export const revalidate = 3600;
export const dynamicParams = true;

const isShop = (path: string) => path === SHOP_PATH || path.startsWith(`${SHOP_PATH}/`);

export async function generateStaticParams(): Promise<Params[]> {
  if (!config.prerender) return [];
  try {
    const index = await getPublishedIndex();
    const posts = await getAllPosts();
    return allRoutes(index, posts)
      .filter((route) => !isSitePath(route))
      .map((route) => splitLocale(route, index.locales, index.defaultLocale))
      .filter(({ locale, path }) => !(locale === index.defaultLocale && isShop(path)))
      .map(({ locale, path }) => ({ lang: locale, path: path === '/' ? [] : path.slice(1).split('/') }));
  } catch (error) {
    console.warn('[loomwork] Skipping prerender: the API is unreachable.', error);
    return [];
  }
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { lang, path } = await params;
  const model = await loadContent(lang, path);
  return model ? toMetadata(model.seo) : {};
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { lang, path } = await params;
  const model = await loadContent(lang, path);
  if (!model) notFound();
  return <PageRenderer model={model} form={await formFor(model)} />;
}
