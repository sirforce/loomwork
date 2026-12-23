<script lang="ts">
  /** Questions from the FAQ collection, as native disclosure widgets; each has an anchor (/faq#slug). */
  import type { SectionView } from '#lib/loomwork/types';
  import { wrapHtmlImages } from '#lib/loomwork/lightbox';
  import { rowsOf } from '#lib/loomwork/showcase';
  let { section }: { section: SectionView } = $props();
  // A question is what the visitor opens: an entry without one (a retired field, a dead reference) is left out
  const faqs = $derived(rowsOf(section.fields.faqs).filter((item) => item.question));
</script>

<section class="container narrow">
  {#if section.fields.heading}<h2>{section.fields.heading}</h2>{/if}
  {#if section.fields.intro}<p class="lead">{section.fields.intro}</p>{/if}
  <div class="faq">
    {#each faqs as item}
      <details id={item.__anchor}>
        <summary>{item.question}</summary>
        <div class="prose">{@html wrapHtmlImages(item.answer ?? '')}</div>
      </details>
    {/each}
  </div>
</section>
