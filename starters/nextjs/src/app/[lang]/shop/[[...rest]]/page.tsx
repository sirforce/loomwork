import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageRenderer, SiteShell } from '@/components/PageRenderer';
import { ShopView } from '@/components/Shop';
import { ShareBar } from '@/components/Layout';
import { formFor, loadContent } from '@/lib/content-route';
import { toMetadata } from '@/lib/metadata';
import { loadShop } from '@/lib/shop-route';

/**
 * /shop, /shop/<product>, /shop/cart and /shop/thanks (spec 057). Rendered per request (category and page come from
 * the query string; product reads are cached for a few minutes). Without a commerce catalog in the CMS, the content
 * at these URLs (if any) renders as usual.
 */
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ lang: string; rest?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { lang, rest = [] } = await params;
  const shop = await loadShop(lang, rest, await searchParams).catch(() => null);
  if (shop === 'content') {
    const model = await loadContent(lang, ['shop', ...rest]);
    return model ? toMetadata(model.seo) : {};
  }
  return shop ? toMetadata(shop.seo) : {};
}

export default async function ShopRoute({ params, searchParams }: Props) {
  const { lang, rest = [] } = await params;
  const shop = await loadShop(lang, rest, await searchParams);
  if (shop === 'content') {
    const model = await loadContent(lang, ['shop', ...rest]);
    if (!model) notFound();
    return <PageRenderer model={model} form={await formFor(model)} />;
  }
  if (!shop) notFound();
  return (
    <SiteShell chrome={shop.chrome} seo={shop.seo}>
      <ShopView html={shop.html} kind={shop.kind} demo={shop.demo} />
      {shop.share && (
        <div className="container section--share">
          <ShareBar share={shop.share} />
        </div>
      )}
    </SiteShell>
  );
}
