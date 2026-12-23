<script setup lang="ts">
/** Quote cards from a testimonials collection. */
import { computed } from 'vue';
import { rowsOf } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const items = computed(() => rowsOf(f.value.testimonials).filter((t) => t.quote));
</script>

<template>
  <section class="container testimonials">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <ul class="testimonial-grid" role="list">
      <li v-for="(t, i) in items" :id="t.__anchor ?? undefined" :key="i" class="testimonial">
        <figure>
          <blockquote><p>{{ t.quote }}</p></blockquote>
          <figcaption v-if="t.name || t.role || t.organisation">
            <strong v-if="t.name">{{ t.name }}</strong>
            <span v-if="t.role || t.organisation" class="muted">{{ [t.role, t.organisation].filter(Boolean).join(', ') }}</span>
          </figcaption>
        </figure>
      </li>
    </ul>
  </section>
</template>
