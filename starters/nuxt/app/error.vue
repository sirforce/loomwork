<script setup lang="ts">
/**
 * Framework-level errors (502 when the API is down). Soft 404s keep [...slug] and site chrome;
 * this view is the fallback with navigation and a home link.
 */
import type { NuxtError } from '#app';

const props = defineProps<{ error: NuxtError }>();
const title =
  props.error.statusCode === 404 ? 'Page not found' : props.error.statusCode === 502 ? 'Temporarily unavailable' : 'Something went wrong';
const text =
  props.error.statusCode === 404
    ? 'The page you were looking for does not exist or has moved.'
    : props.error.statusCode === 502
      ? 'This site could not reach its content API. Please try again in a moment.'
      : props.error.statusMessage || props.error.message;
useHead({ title, meta: [{ name: 'robots', content: 'noindex' }] });
</script>

<template>
  <header class="site-header">
    <div class="container header-inner">
      <a class="site-logo" href="/">Home</a>
      <nav aria-label="Primary">
        <ul role="list" class="nav-links">
          <li><a href="/">Home</a></li>
          <li><a href="/contact">Contact</a></li>
        </ul>
      </nav>
    </div>
  </header>
  <main id="main" class="container narrow not-found" tabindex="-1">
    <h1>{{ title }}</h1>
    <p>{{ text }}</p>
    <p><a href="/" class="button">Go to the home page</a></p>
  </main>
</template>
