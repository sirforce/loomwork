<script lang="ts">
  /** Quote cards from a testimonials collection. */
  import { rowsOf } from '#lib/loomwork/showcase';
  import type { SectionView } from '#lib/loomwork/types';
  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const items = $derived(rowsOf(f.testimonials).filter((t) => t.quote));
</script>

<section class="container testimonials">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <ul class="testimonial-grid" role="list">
    {#each items as t, i (i)}
      <li class="testimonial" id={t.__anchor ?? undefined}>
        <figure>
          <blockquote><p>{t.quote}</p></blockquote>
          {#if t.name || t.role || t.organisation}<figcaption>{#if t.name}<strong>{t.name}</strong>{/if}{#if t.role || t.organisation}<span class="muted">{[t.role, t.organisation].filter(Boolean).join(', ')}</span>{/if}</figcaption>{/if}
        </figure>
      </li>
    {/each}
  </ul>
</section>
