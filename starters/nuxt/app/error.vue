<script setup lang="ts">
import type { NuxtError } from '#app';
defineProps<{ error: NuxtError }>();
useHead({ title: 'Error', meta: [{ name: 'robots', content: 'noindex' }] });
</script>

<template>
  <main class="container narrow not-found">
    <h1>{{ error.statusCode === 404 ? 'Page not found' : 'Something went wrong' }}</h1>
    <p>{{ error.statusMessage || error.message }}</p>
    <p><a href="/" class="button">Go to the home page</a></p>
  </main>
</template>
