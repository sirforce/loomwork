<script setup lang="ts">
/** "Fictitious, for demonstration only": next to prices, menus, plans, bookings, events and jobs on demos. */
defineProps<{ text?: string }>();
</script>

<template>
  <p v-if="text" class="demo-notice"><span aria-hidden="true">ⓘ </span>{{ text }}</p>
</template>
