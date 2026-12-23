<script setup lang="ts">
import type { SectionView } from '../../../shared/loomwork/types';
import { wrapHtmlImages } from '../../../shared/loomwork/lightbox';
defineProps<{ section: SectionView }>();
</script>

<template>
  <section class="container narrow">
    <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
    <div v-if="section.fields.body" class="prose" v-html="wrapHtmlImages(section.fields.body)" />
  </section>
</template>
