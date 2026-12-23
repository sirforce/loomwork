<script lang="ts">
  import type { SectionView } from '#lib/loomwork/types';
  import LwImage from '../LwImage.svelte';
  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
</script>

{#if f.quote}
  <section class="container narrow">
    <figure class="quote">
      <blockquote><p>{f.quote}</p></blockquote>
      {#if f.attribution}
        <figcaption>
          {#if f.image}<LwImage image={{ ...f.image, alt: '' }} class="quote-image" sizes="64px" />{/if}
          <span>
            <strong>{f.attribution}</strong>
            {#if f.role}<span class="muted">{f.role}</span>{/if}
          </span>
        </figcaption>
      {/if}
    </figure>
  </section>
{/if}
