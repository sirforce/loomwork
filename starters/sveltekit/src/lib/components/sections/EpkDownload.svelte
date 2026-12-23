<script lang="ts">
  /** Press kit: PDF and photo ZIP downloads, press photos (each links to the full image), the tech rider and a contact. */
  import { srcOf } from '#lib/loomwork/showcase';
  import { lightboxAttrs, wrapHtmlImages } from '#lib/loomwork/lightbox';
  import type { SectionView } from '#lib/loomwork/types';
  import LwImage from '../LwImage.svelte';

  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const pdf = $derived(srcOf(f.pdf));
  const zip = $derived(srcOf(f.zip));
  const photos = $derived(((Array.isArray(f.photos) ? f.photos : []) as unknown[]).filter((p): p is { src: string; alt: string } => !!srcOf(p) && typeof p === 'object'));
  // Each photo keeps its link to the full-size file (it opens in the lightbox with JavaScript, always: it is the
  // press kit's own full-size link). A photo without alt text is named by its link.
  const zoom = (p: { src: string; alt: string }, i: number) => ({
    ...lightboxAttrs(p, { always: true }),
    ...(!p.alt?.trim() && { 'aria-label': `Press photo ${i + 1} (full size)` }),
  });
  const email = $derived(typeof f.contact_email === 'string' && /^[^\s@]+@[^\s@]+$/.test(f.contact_email) ? f.contact_email : null);
</script>

<section class="container epk">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  {#if pdf || zip}
    <p class="epk-downloads">
      {#if pdf}<a class="button" href={pdf} download>{f.pdf_label || 'Press kit (PDF)'}</a>{/if}
      {#if zip}<a class="button button-secondary" href={zip} download>{f.zip_label || 'Press photos (ZIP)'}</a>{/if}
    </p>
  {/if}
  {#if photos.length}
    <ul class="epk-photos" role="list" data-lightbox-group="">
      {#each photos as p, i (i)}<li><a class="lw-lightbox-link" {...zoom(p, i)} target="_blank" rel="noopener"><LwImage image={p} sizes="(min-width: 1024px) 25vw, 50vw" /><span class="visually-hidden"> (full size)</span></a></li>{/each}
    </ul>
  {/if}
  {#if f.rider}<div class="prose epk-rider"><h3>Tech rider</h3>{@html wrapHtmlImages(f.rider)}</div>{/if}
  {#if email}<p>Press contact: <a href="mailto:{email}">{email}</a></p>{/if}
</section>
