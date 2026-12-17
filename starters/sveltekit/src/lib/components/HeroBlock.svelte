<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { Hero } from '#lib/loomwork/types';
  import DemoNotice from './DemoNotice.svelte';
  import LwImage from './LwImage.svelte';

  /** `zoom`: the image is the content's own (an item's main image), so it opens in the lightbox; a page hero doesn't. */
  let { hero, zoom = false, before, children }: { hero: Hero; zoom?: boolean; before?: Snippet; children?: Snippet } = $props();
</script>

{#if hero.announcement}<div class="announcement-bar"><div class="container"><p class="announcement" role="note">{hero.announcement}</p></div></div>{/if}
<header class="hero" class:hero-with-image={hero.image}>
  <div class="container hero-inner">
    <div class="hero-text">
      {@render before?.()}
      {#if hero.eyebrow}<p class="eyebrow">{hero.eyebrow}</p>{/if}
      <h1>{hero.title}</h1>
      {#if hero.subtitle}<p class="lead">{hero.subtitle}</p>{/if}
      {#if hero.actions.length}
        <p class="actions">
          {#each hero.actions as a, i (a.href)}<a href={a.href} class="button" class:button-secondary={i > 0}>{a.label}</a>{/each}
        </p>
      {/if}
      <DemoNotice text={hero.notice} />
      {@render children?.()}
    </div>
    {#if hero.image}<LwImage image={hero.image} eager class="hero-image" lightbox={zoom} />{/if}
  </div>
</header>
