<script setup lang="ts">
/** The persistent audio player (spec 059) sits outside <NuxtPage>, so it keeps playing across navigation. */
import AudioPlayer from './components/AudioPlayer.vue';
import { useSiteTheme } from './composables/useSiteTheme';
const siteName = useState<string>('lw-site-name', () => '');
// The site's theme (spec 060): attributes on <html>, tokens and fonts in the head
await useSiteTheme();
</script>

<template>
  <NuxtPage />
  <AudioPlayer :site-name="siteName" />
</template>
