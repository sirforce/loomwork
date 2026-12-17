<script setup lang="ts">
import type { SectionView } from '../../../shared/loomwork/types';
import AppLink from '../AppLink.vue';
import LwImage from '../LwImage.vue';
defineProps<{ section: SectionView }>();
</script>

<template>
  <section class="container">
    <header v-if="section.fields.heading || section.fields.intro" class="section-header">
      <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
      <p v-if="section.fields.intro" class="lead">{{ section.fields.intro }}</p>
    </header>
    <ul class="feature-grid" :data-columns="section.fields.columns ?? '3'" role="list">
      <li v-for="(item, i) in section.fields.items ?? []" :key="i" class="feature">
        <LwImage v-if="item.icon" :image="{ ...item.icon, alt: '' }" class="feature-icon" sizes="48px" />
        <h3>
          <AppLink v-if="item.link_url" :href="item.link_url">{{ item.title }}</AppLink>
          <template v-else>{{ item.title }}</template>
        </h3>
        <p v-if="item.text">{{ item.text }}</p>
      </li>
    </ul>
  </section>
</template>
