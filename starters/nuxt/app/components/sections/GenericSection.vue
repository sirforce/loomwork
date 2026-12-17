<script setup lang="ts">
/** Any section type the starter has no component for: heading and intro, then the generic field renderer. */
import { computed } from 'vue';
import type { SectionView } from '../../../shared/loomwork/types';
import FieldViews from '../FieldViews.vue';

const props = defineProps<{ section: SectionView }>();
const views = computed(() => props.section.views.filter((v) => v.key !== 'heading' && v.key !== 'intro'));
</script>

<template>
  <section class="container">
    <header v-if="section.fields.heading || section.fields.intro || section.fields.eyebrow" class="section-header">
      <p v-if="section.fields.eyebrow" class="eyebrow">{{ section.fields.eyebrow }}</p>
      <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
      <p v-if="section.fields.intro" class="lead">{{ section.fields.intro }}</p>
    </header>
    <FieldViews :views="views" nested />
    <p v-if="section.fields.caption" class="section-caption">{{ section.fields.caption }}</p>
  </section>
</template>
