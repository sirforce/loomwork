<script lang="ts">
  /**
   * <head> from the item's resolved seo block: title, meta (description, robots,
   * Open Graph, X), canonical and hreflang links, and JSON-LD. Nothing here is
   * hard-coded; everything comes from the API via headTags() from @loomwork-cms/client.
   */
  import { headTags, type SeoBlock } from '@loomwork-cms/client';

  let { seo }: { seo: SeoBlock } = $props();
  const tags = $derived(headTags(seo));
  const title = $derived(tags.find((t) => t.tag === 'title'));
  const metas = $derived(tags.filter((t) => t.tag === 'meta'));
  const links = $derived(tags.filter((t) => t.tag === 'link'));
  // headTags escapes "<", ">" and "&" inside JSON-LD (safeJsonLd), so it can't close the script element.
  const jsonLd = $derived(tags.filter((t) => t.tag === 'script').map((t) => `<script type="application/ld+json">${t.children}</` + 'script>'));
</script>

<svelte:head>
  {#if title}<title>{title.children}</title>{/if}
  {#each metas as m}<meta {...m.attrs} />{/each}
  {#each links as l}<link {...l.attrs} />{/each}
  {#each jsonLd as script}{@html script}{/each}
</svelte:head>
