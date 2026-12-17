<script setup lang="ts">
/** Items that live under this page: cards linking to their own routes, or inline items with anchors. */
import type { Listing } from '../../shared/loomwork/types';
import CardGrid from './CardGrid.vue';
import DemoNotice from './DemoNotice.vue';
import FieldViews from './FieldViews.vue';

defineProps<{ listing: Listing; showTitle?: boolean }>();
</script>

<template>
  <section class="container listing">
    <h2 v-if="showTitle">{{ listing.title }}</h2>
    <DemoNotice :text="listing.notice" />
    <CardGrid v-if="listing.mode === 'cards'" :cards="listing.cards" />
    <div v-else class="inline-items">
      <article v-for="item in listing.inline" :id="item.anchor" :key="item.anchor" class="inline-item">
        <h3>{{ item.title }}</h3>
        <FieldViews :views="item.views.filter((v) => !['name', 'title', 'question'].includes(v.key))" nested />
      </article>
    </div>
  </section>
</template>
