<script lang="ts">
  /** Items that live under this page: cards linking to their own routes, or inline items with anchors. */
  import type { Listing } from '#lib/loomwork/types';
  import CardGrid from './CardGrid.svelte';
  import DemoNotice from './DemoNotice.svelte';
  import FieldViews from './FieldViews.svelte';

  let { listing, showTitle = false }: { listing: Listing; showTitle?: boolean } = $props();
</script>

<section class="container listing">
  {#if showTitle}<h2>{listing.title}</h2>{/if}
  <DemoNotice text={listing.notice} />
  {#if listing.mode === 'cards'}
    <CardGrid cards={listing.cards} />
  {:else}
    <div class="inline-items">
      {#each listing.inline as item (item.anchor)}
        <article id={item.anchor} class="inline-item">
          <h3>{item.title}</h3>
          <FieldViews views={item.views.filter((v) => !['name', 'title', 'question'].includes(v.key))} nested />
        </article>
      {/each}
    </div>
  {/if}
</section>
