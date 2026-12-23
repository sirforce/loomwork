<script setup lang="ts">
/** Questions from the FAQ collection, as native disclosure widgets; each has an anchor (/faq#slug). */
import type { SectionView } from '../../../shared/loomwork/types';
import { computed } from 'vue';
import { wrapHtmlImages } from '../../../shared/loomwork/lightbox';
import { rowsOf } from '../../../shared/loomwork/showcase';
const props = defineProps<{ section: SectionView }>();
// A question is what the visitor opens: an entry without one (a retired field, a dead reference) is left out
const faqs = computed(() => rowsOf(props.section.fields.faqs).filter((item) => item.question));
</script>

<template>
  <section class="container narrow">
    <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
    <p v-if="section.fields.intro" class="lead">{{ section.fields.intro }}</p>
    <div class="faq">
      <details v-for="(item, i) in faqs" :id="item.__anchor" :key="i">
        <summary>{{ item.question }}</summary>
        <div class="prose" v-html="wrapHtmlImages(item.answer ?? '')" />
      </details>
    </div>
  </section>
</template>
