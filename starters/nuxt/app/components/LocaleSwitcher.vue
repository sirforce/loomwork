<script setup lang="ts">
/** Language links from the item's hreflang alternates (and the site's locales for this path). */
import type { Chrome } from '../../shared/loomwork/types';
defineProps<{ chrome: Chrome }>();
</script>

<template>
  <ul v-if="chrome.locales.length" class="locales" role="list" :aria-label="chrome.t.language">
    <li v-for="l in chrome.locales" :key="l.locale">
      <a :href="l.href" :hreflang="l.locale" :lang="l.locale" :aria-current="l.current ? 'true' : undefined">
        {{ chrome.t[`locale:${l.locale}`] ?? l.locale }}
      </a>
    </li>
  </ul>
</template>
