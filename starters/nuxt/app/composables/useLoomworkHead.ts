import { headTags } from '@loomwork-cms/client';
import type { SeoBlock } from '@loomwork-cms/client';
import type { Ref } from 'vue';

/**
 * <head> from the item's resolved seo block: title, meta (description, robots,
 * Open Graph, X), canonical and hreflang links, and JSON-LD. Nothing here is
 * hard-coded; everything comes from the API.
 */
export function useLoomworkHead(seo: Ref<SeoBlock | undefined>, lang: Ref<string>) {
  useHead(() => {
    const tags = seo.value ? headTags(seo.value) : [];
    return {
      htmlAttrs: { lang: lang.value },
      title: tags.find((t) => t.tag === 'title')?.children,
      // Plain attribute objects from headTags(); unhead's typed unions are stricter than needed here.
      meta: tags.filter((t) => t.tag === 'meta').map((t) => ({ ...t.attrs })) as never[],
      link: tags.filter((t) => t.tag === 'link').map((t) => ({ ...t.attrs })) as never[],
      script: tags
        .filter((t) => t.tag === 'script')
        // headTags already escapes "<", ">" and "&" in JSON-LD (safeJsonLd)
        .map((t) => ({ type: 'application/ld+json' as const, innerHTML: (t as { children: string }).children })),
    };
  });
}
