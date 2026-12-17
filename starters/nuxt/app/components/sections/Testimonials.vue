<script setup lang="ts">
/** Quote cards from a testimonials collection. */
import { computed } from 'vue';
import type { SectionView } from '../../../shared/loomwork/types';
const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const items = computed(() => ((f.value.testimonials ?? []) as Array<Record<string, any>>).filter((t) => t && typeof t === 'object' && t.quote));
</script>

<template>
  <section class="container testimonials">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <ul class="testimonial-grid" role="list">
      <li v-for="t in items" :id="t.__anchor ?? undefined" :key="t.slug ?? t.name" class="testimonial">
        <figure>
          <blockquote><p>{{ t.quote }}</p></blockquote>
          <figcaption>
            <strong>{{ t.name }}</strong>
            <span v-if="t.role || t.organisation" class="muted">{{ [t.role, t.organisation].filter(Boolean).join(', ') }}</span>
          </figcaption>
        </figure>
      </li>
    </ul>
  </section>
</template>
