<script setup lang="ts">
import type { SectionView } from '../../../shared/loomwork/types';
import AppLink from '../AppLink.vue';
defineProps<{ section: SectionView }>();
</script>

<template>
  <section class="container">
    <div class="cta" :data-background="section.fields.background ?? 'primary'">
      <h2>{{ section.fields.heading }}</h2>
      <p v-if="section.fields.text">{{ section.fields.text }}</p>
      <p v-if="section.fields.button_url && section.fields.button_label">
        <AppLink :href="section.fields.button_url" class="button">{{ section.fields.button_label }}</AppLink>
      </p>
    </div>
  </section>
</template>
