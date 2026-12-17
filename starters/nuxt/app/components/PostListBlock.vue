<script setup lang="ts">
import type { PostList } from '../../shared/loomwork/types';
import AppLink from './AppLink.vue';
import CardGrid from './CardGrid.vue';

defineProps<{ posts: PostList; t: Record<string, string>; blogHref: string; showHeading?: boolean }>();
</script>

<template>
  <section class="container posts">
    <h2 v-if="showHeading">{{ posts.heading }}</h2>
    <nav class="filters" :aria-label="t.categories">
      <ul role="list">
        <li><AppLink :href="blogHref">{{ t.all }}</AppLink></li>
        <li v-for="c in posts.filters.categories" :key="c.href"><AppLink :href="c.href">{{ c.label }}</AppLink></li>
      </ul>
    </nav>
    <CardGrid v-if="posts.cards.length" :cards="posts.cards" heading-level="h2" />
    <p v-else>{{ t.noPosts }}</p>
    <nav v-if="posts.prev || posts.next" class="pagination" :aria-label="t.page">
      <AppLink v-if="posts.prev" :href="posts.prev" rel="prev">← {{ t.newer }}</AppLink>
      <span>{{ t.page }} {{ posts.page }}</span>
      <AppLink v-if="posts.next" :href="posts.next" rel="next">{{ t.older }} →</AppLink>
    </nav>
    <details class="more-filters">
      <summary>{{ t.tags }} · {{ t.authors }}</summary>
      <ul role="list" class="tag-list">
        <li v-for="tag in posts.filters.tags" :key="tag.href"><AppLink :href="tag.href" class="badge">{{ tag.label }}</AppLink></li>
      </ul>
      <ul role="list" class="tag-list">
        <li v-for="a in posts.filters.authors" :key="a.href"><AppLink :href="a.href">{{ a.label }}</AppLink></li>
      </ul>
    </details>
  </section>
</template>
