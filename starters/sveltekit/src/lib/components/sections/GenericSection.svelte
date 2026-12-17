<script lang="ts">
  /** Any section type the starter has no component for: heading and intro, then the generic field renderer. */
  import type { SectionView } from '#lib/loomwork/types';
  import FieldViews from '../FieldViews.svelte';
  let { section }: { section: SectionView } = $props();
  const views = $derived(section.views.filter((v) => v.key !== 'heading' && v.key !== 'intro'));
</script>

<section class="container">
  {#if section.fields.heading || section.fields.intro || section.fields.eyebrow}
    <header class="section-header">
      {#if section.fields.eyebrow}<p class="eyebrow">{section.fields.eyebrow}</p>{/if}
      {#if section.fields.heading}<h2>{section.fields.heading}</h2>{/if}
      {#if section.fields.intro}<p class="lead">{section.fields.intro}</p>{/if}
    </header>
  {/if}
  <FieldViews {views} nested />
  {#if section.fields.caption}<p class="section-caption">{section.fields.caption}</p>{/if}
</section>
