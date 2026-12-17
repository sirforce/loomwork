<script lang="ts">
  import { galleryCaption } from '#lib/loomwork/lightbox';
  import type { Img, SectionView } from '#lib/loomwork/types';
  import LwImage from '../LwImage.svelte';
  let { section }: { section: SectionView } = $props();
  // Every image opens in the lightbox, whatever its alt text, and the gallery is one group; each has a caption.
  const images = $derived((section.fields.images ?? []) as Img[]);
</script>

<section class="container">
  {#if section.fields.heading}<h2>{section.fields.heading}</h2>{/if}
  <figure class="gallery">
    <div class="gallery-grid" data-lightbox-group="">
      {#each images as img, i}<LwImage
          image={img}
          sizes="(min-width: 640px) 33vw, 100vw"
          lightbox={{ gallery: true, caption: galleryCaption(img.alt, section.fields.heading, i, images.length) }}
        />{/each}
    </div>
    {#if section.fields.caption}<figcaption>{section.fields.caption}</figcaption>{/if}
  </figure>
</section>
