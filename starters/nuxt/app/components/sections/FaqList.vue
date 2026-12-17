<script setup lang="ts">
/** Questions from the FAQ collection, as native disclosure widgets; each has an anchor (/faq#slug). */
import type { SectionView } from '../../../shared/loomwork/types';
import { wrapHtmlImages } from '../../../shared/loomwork/lightbox';
defineProps<{ section: SectionView }>();
</script>

<template>
  <section class="container narrow">
    <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
    <p v-if="section.fields.intro" class="lead">{{ section.fields.intro }}</p>
    <div class="faq">
      <details v-for="(item, i) in section.fields.faqs ?? []" :id="item.__anchor" :key="i">
        <summary>{{ item.question }}</summary>
        <div class="prose" v-html="wrapHtmlImages(item.answer)" />
      </details>
    </div>
  </section>
</template>
