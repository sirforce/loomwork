<script setup lang="ts">
import type { SectionView } from '../../../shared/loomwork/types';
import AppLink from '../AppLink.vue';
import LwImage from '../LwImage.vue';
import { wrapHtmlImages } from '../../../shared/loomwork/lightbox';
defineProps<{ section: SectionView }>();
</script>

<template>
  <section class="container image-text" :data-image="section.fields.image_position === 'left' ? 'left' : 'right'">
    <div class="image-text-body">
      <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
      <div v-if="section.fields.body" class="prose" v-html="wrapHtmlImages(section.fields.body)" />
      <p v-if="section.fields.cta_url && section.fields.cta_label">
        <AppLink :href="section.fields.cta_url" class="button">{{ section.fields.cta_label }}</AppLink>
      </p>
    </div>
    <LwImage v-if="section.fields.image" :image="section.fields.image" class="image-text-media" lightbox />
  </section>
</template>
