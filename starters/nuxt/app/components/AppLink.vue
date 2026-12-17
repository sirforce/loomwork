<script setup lang="ts">
/** Internal paths use client-side navigation; everything else is a plain link. */
import { computed } from 'vue';
const props = defineProps<{ href: string }>();
const internal = computed(() => props.href.startsWith('/') && !props.href.startsWith('//') && !props.href.includes('#'));
</script>

<template>
  <NuxtLink v-if="internal" :to="href"><slot /></NuxtLink>
  <a v-else :href="href"><slot /></a>
</template>
