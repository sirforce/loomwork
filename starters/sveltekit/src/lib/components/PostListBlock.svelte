<script lang="ts">
  import type { PostList } from '#lib/loomwork/types';
  import CardGrid from './CardGrid.svelte';

  let { posts, t, blogHref }: { posts: PostList; t: Record<string, string>; blogHref: string } = $props();
</script>

<section class="container posts">
  <nav class="filters" aria-label={t.categories}>
    <ul role="list">
      <li><a href={blogHref}>{t.all}</a></li>
      {#each posts.filters.categories as c (c.href)}<li><a href={c.href}>{c.label}</a></li>{/each}
    </ul>
  </nav>
  {#if posts.cards.length}<CardGrid cards={posts.cards} headingLevel="h2" />{:else}<p>{t.noPosts}</p>{/if}
  {#if posts.prev || posts.next}
    <nav class="pagination" aria-label={t.page}>
      {#if posts.prev}<a href={posts.prev} rel="prev">← {t.newer}</a>{/if}
      <span>{t.page} {posts.page}</span>
      {#if posts.next}<a href={posts.next} rel="next">{t.older} →</a>{/if}
    </nav>
  {/if}
  <details class="more-filters">
    <summary>{t.tags} · {t.authors}</summary>
    <ul role="list" class="tag-list">
      {#each posts.filters.tags as tag (tag.href)}<li><a href={tag.href} class="badge">{tag.label}</a></li>{/each}
    </ul>
    <ul role="list" class="tag-list">
      {#each posts.filters.authors as a (a.href)}<li><a href={a.href}>{a.label}</a></li>{/each}
    </ul>
  </details>
</section>
