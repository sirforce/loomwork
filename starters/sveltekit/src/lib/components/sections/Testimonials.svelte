<script lang="ts">
  /** Quote cards from a testimonials collection. */
  import type { SectionView } from '#lib/loomwork/types';
  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
  const items = $derived(((f.testimonials ?? []) as Array<Record<string, any>>).filter((t) => t && typeof t === 'object' && t.quote));
</script>

<section class="container testimonials">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <ul class="testimonial-grid" role="list">
    {#each items as t (t.slug ?? t.name)}
      <li class="testimonial" id={t.__anchor ?? undefined}>
        <figure>
          <blockquote><p>{t.quote}</p></blockquote>
          <figcaption><strong>{t.name}</strong>{#if t.role || t.organisation}<span class="muted">{[t.role, t.organisation].filter(Boolean).join(', ')}</span>{/if}</figcaption>
        </figure>
      </li>
    {/each}
  </ul>
</section>
