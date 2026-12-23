<script lang="ts">
  import type { SectionView } from '#lib/loomwork/types';
  import { wrapHtmlImages } from '#lib/loomwork/lightbox';
  let { section }: { section: SectionView } = $props();
</script>

<section class="container narrow">
  {#if section.fields.heading}<h2>{section.fields.heading}</h2>{/if}
  {#if section.fields.body}<div class="prose">{@html wrapHtmlImages(section.fields.body)}</div>{/if}
</section>
