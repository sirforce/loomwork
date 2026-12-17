<script setup lang="ts">
import type { SectionView } from '../../../shared/loomwork/types';
defineProps<{ section: SectionView }>();
</script>

<template>
  <section class="container">
    <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
    <dl class="stats">
      <div v-for="(item, i) in section.fields.items ?? []" :key="i" class="stat">
        <dt>{{ item.label }}</dt>
        <dd>{{ item.value }}</dd>
      </div>
    </dl>
  </section>
</template>
