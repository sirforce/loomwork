<script setup lang="ts">
import type { Card } from '../../shared/loomwork/types';
import AppLink from './AppLink.vue';
import LwImage from './LwImage.vue';

defineProps<{ cards: Card[]; headingLevel?: 'h2' | 'h3' }>();
</script>

<template>
  <ul class="cards" role="list">
    <li v-for="(card, i) in cards" :key="`${card.href ?? ''}-${i}`" class="card">
      <LwImage
        v-if="card.image"
        :image="card.image"
        :class="card.fit ? `card-image card-image--${card.fit}` : 'card-image'"
        :lightbox="!card.href && !card.fit"
        :sizes="card.fit ? '160px' : '(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw'"
      />
      <div class="card-body">
        <p v-if="card.badges?.length" class="badges">
          <span v-for="b in card.badges" :key="b" class="badge">{{ b }}</span>
        </p>
        <component :is="headingLevel ?? 'h3'" class="card-title">
          <AppLink v-if="card.href" :href="card.href" class="card-link">{{ card.title }}</AppLink>
          <template v-else>{{ card.title }}</template>
        </component>
        <p v-if="card.summary" class="card-summary">{{ card.summary }}</p>
      </div>
    </li>
  </ul>
</template>
