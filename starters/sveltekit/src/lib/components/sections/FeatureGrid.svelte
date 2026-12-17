<script lang="ts">
  import type { SectionView } from '#lib/loomwork/types';
  import LwImage from '../LwImage.svelte';
  let { section }: { section: SectionView } = $props();
  const f = $derived(section.fields);
</script>

<section class="container">
  {#if f.heading || f.intro}
    <header class="section-header">
      {#if f.heading}<h2>{f.heading}</h2>{/if}
      {#if f.intro}<p class="lead">{f.intro}</p>{/if}
    </header>
  {/if}
  <ul class="feature-grid" data-columns={f.columns ?? '3'} role="list">
    {#each f.items ?? [] as item}
      <li class="feature">
        {#if item.icon}<LwImage image={{ ...item.icon, alt: '' }} class="feature-icon" sizes="48px" />{/if}
        <h3>{#if item.link_url}<a href={item.link_url}>{item.title}</a>{:else}{item.title}{/if}</h3>
        {#if item.text}<p>{item.text}</p>{/if}
      </li>
    {/each}
  </ul>
</section>
