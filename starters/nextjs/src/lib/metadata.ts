import type { Metadata } from 'next';
import type { ResolvedSeo } from './loomwork/seo';

const v = (s: string | null | undefined) => (s ? s : undefined);

const metaContents = (seo: ResolvedSeo, property: string): string[] =>
  (seo.meta_tags ?? []).filter((m) => m.property === property && m.content).map((m) => m.content);
const metaContent = (seo: ResolvedSeo, property: string): string | null => metaContents(seo, property)[0] ?? null;

/** A product page (og:type product, spec 062)? */
export const isProduct = (seo: ResolvedSeo | null | undefined): boolean =>
  !!seo && (seo.open_graph?.type === 'product' || metaContent(seo, 'og:type') === 'product');

/**
 * The Open Graph tags Next's metadata can't express: og:type=product with product:price:amount and
 * product:price:currency (from the structured block, else the API's meta_tags). Rendered by <ProductMeta>, which React
 * hoists into <head>.
 */
export function productMeta(seo: ResolvedSeo | null | undefined): Array<{ property: string; content: string }> {
  if (!seo || !isProduct(seo)) return [];
  const product = seo.open_graph?.product;
  const amount = product?.price_amount ?? metaContent(seo, 'product:price:amount');
  const currency = product?.price_currency ?? metaContent(seo, 'product:price:currency');
  return [
    { property: 'og:type', content: 'product' },
    ...(amount ? [{ property: 'product:price:amount', content: String(amount) }] : []),
    ...(currency ? [{ property: 'product:price:currency', content: String(currency) }] : []),
  ];
}

/**
 * Map the API's resolved seo block to Next.js metadata. Nothing is hard-coded: every
 * value comes from the block (JSON-LD is rendered in the page, see <JsonLd>).
 */
export function toMetadata(seo: ResolvedSeo | null | undefined): Metadata {
  if (!seo) return {};
  const og = seo.open_graph ?? {};
  const tw = seo.twitter ?? {};
  const languages = Object.fromEntries((seo.alternates ?? []).filter((a) => a.hreflang && a.href).map((a) => [a.hreflang, a.href]));
  const article = og.type === 'article' ? og.article ?? undefined : undefined;
  const section = article?.section ?? metaContent(seo, 'article:section');
  const tags = article?.tags?.length ? article.tags : metaContents(seo, 'article:tag');
  const images = og.image ? [{ url: og.image, ...(og.image_alt && { alt: og.image_alt }) }] : undefined;
  return {
    title: { absolute: seo.title },
    description: v(seo.description),
    robots: v(seo.robots),
    alternates: {
      canonical: v(seo.canonical),
      ...(Object.keys(languages).length && { languages }),
    },
    openGraph: {
      title: v(og.title),
      description: v(og.description),
      url: v(og.url),
      siteName: v(og.site_name),
      locale: v(og.locale),
      images,
      ...(og.type === 'article'
        ? {
            type: 'article' as const,
            publishedTime: v(article?.published_time),
            modifiedTime: v(article?.modified_time),
            authors: article?.author ? [article.author] : undefined,
            section: v(section),
            tags: tags.length ? tags : undefined,
          }
        : // og:type=product and its price are not in Next's metadata types: <ProductMeta> renders them (spec 062)
          isProduct(seo)
          ? {}
          : { type: 'website' as const }),
    },
    twitter: {
      card: tw.card ?? (tw.image ? 'summary_large_image' : 'summary'),
      site: v(tw.site),
      title: v(tw.title),
      description: v(tw.description),
      images: tw.image ? [{ url: tw.image, ...(tw.image_alt && { alt: tw.image_alt }) }] : undefined,
    },
  };
}
