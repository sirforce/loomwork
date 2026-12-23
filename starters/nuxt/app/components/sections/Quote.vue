<script setup lang="ts">
import type { SectionView } from '../../../shared/loomwork/types';
import LwImage from '../LwImage.vue';
defineProps<{ section: SectionView }>();
</script>

<template>
  <section v-if="section.fields.quote" class="container narrow">
    <figure class="quote">
      <blockquote>
        <p>{{ section.fields.quote }}</p>
      </blockquote>
      <figcaption v-if="section.fields.attribution">
        <LwImage v-if="section.fields.image" :image="{ ...section.fields.image, alt: '' }" class="quote-image" sizes="64px" />
        <span>
          <strong>{{ section.fields.attribution }}</strong>
          <span v-if="section.fields.role" class="muted">{{ section.fields.role }}</span>
        </span>
      </figcaption>
    </figure>
  </section>
</template>
