<script setup lang="ts">
import type { Hero } from '../../shared/loomwork/types';
import AppLink from './AppLink.vue';
import DemoNotice from './DemoNotice.vue';
import LwImage from './LwImage.vue';

/** `zoom`: the image is the content's own (an item's main image), so it opens in the lightbox; a page hero doesn't. */
defineProps<{ hero: Hero; zoom?: boolean }>();
</script>

<template>
  <div v-if="hero.announcement" class="announcement-bar">
    <div class="container"><p class="announcement" role="note">{{ hero.announcement }}</p></div>
  </div>
  <header class="hero" :class="{ 'hero-with-image': hero.image }">
    <div class="container hero-inner">
      <div class="hero-text">
        <slot name="before" />
        <p v-if="hero.eyebrow" class="eyebrow">{{ hero.eyebrow }}</p>
        <h1>{{ hero.title }}</h1>
        <p v-if="hero.subtitle" class="lead">{{ hero.subtitle }}</p>
        <p v-if="hero.actions.length" class="actions">
          <AppLink v-for="(a, i) in hero.actions" :key="a.href" :href="a.href" :class="['button', i > 0 && 'button-secondary']">{{ a.label }}</AppLink>
        </p>
        <DemoNotice :text="hero.notice" />
        <slot />
      </div>
      <LwImage v-if="hero.image" :image="hero.image" eager class="hero-image" :lightbox="zoom" />
    </div>
  </header>
</template>
