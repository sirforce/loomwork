<script lang="ts">
  import type { Card } from '#lib/loomwork/types';
  import LwImage from './LwImage.svelte';

  let { cards, headingLevel = 'h3' }: { cards: Card[]; headingLevel?: 'h2' | 'h3' } = $props();
</script>

<ul class="cards" role="list">
  {#each cards as card, i (`${card.href ?? ''}-${i}`)}
    <li class="card">
      {#if card.image}<LwImage
          image={card.image}
          class={card.fit ? `card-image card-image--${card.fit}` : 'card-image'}
          lightbox={!card.href && !card.fit}
          sizes={card.fit ? '160px' : '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw'}
        />{/if}
      <div class="card-body">
        {#if card.badges?.length}
          <p class="badges">{#each card.badges as b}<span class="badge">{b}</span>{/each}</p>
        {/if}
        <svelte:element this={headingLevel} class="card-title">
          {#if card.href}<a href={card.href} class="card-link">{card.title}</a>{:else}{card.title}{/if}
        </svelte:element>
        {#if card.summary}<p class="card-summary">{card.summary}</p>{/if}
      </div>
    </li>
  {/each}
</ul>
