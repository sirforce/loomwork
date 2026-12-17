<script lang="ts">
  import type { SectionView } from '#lib/loomwork/types';
  import { wrapHtmlImages } from '#lib/loomwork/lightbox';
  import LwImage from '../LwImage.svelte';
  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
</script>

<section class="container image-text" data-image={f.image_position === 'left' ? 'left' : 'right'}>
  <div class="image-text-body">
    {#if f.heading}<h2>{f.heading}</h2>{/if}
    {#if f.body}<div class="prose">{@html wrapHtmlImages(f.body)}</div>{/if}
    {#if f.cta_url && f.cta_label}<p><a href={f.cta_url} class="button">{f.cta_label}</a></p>{/if}
  </div>
  {#if f.image}<LwImage image={f.image} class="image-text-media" lightbox />{/if}
</section>
