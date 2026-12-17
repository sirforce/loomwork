<script lang="ts">
  /** A sticky in-page navigation for one-page layouts: links to section anchors (or other pages). */
  import { anchorHref } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  let { section }: { section: SectionView } = $props();
  const links = $derived(
    ((section.fields.links ?? []) as Array<{ label?: string; anchor?: string }>).flatMap((l) => {
      const href = anchorHref(l.anchor);
      return href && l.label ? [{ href, label: l.label }] : [];
    })
  );
</script>

{#if links.length}
  <nav class="anchor-nav" aria-label={section.fields.heading || 'On this page'}>
    <ul role="list" class="container">
      {#each links as l (l.href)}<li><a href={l.href}>{l.label}</a></li>{/each}
    </ul>
  </nav>
{/if}
