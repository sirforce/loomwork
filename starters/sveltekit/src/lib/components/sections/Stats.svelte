<script lang="ts">
  import type { SectionView } from '#lib/loomwork/types';
  let { section }: { section: SectionView } = $props();
</script>

<section class="container">
  {#if section.fields.heading}<h2>{section.fields.heading}</h2>{/if}
  <dl class="stats">
    {#each section.fields.items ?? [] as item}
      <div class="stat"><dt>{item.label}</dt><dd>{item.value}</dd></div>
    {/each}
  </dl>
</section>
