<script setup lang="ts">
/**
 * A third-party player behind consent: a click-to-load placeholder naming the platform until the visitor loads it
 * (once, or always with "Always load music players"), or allowed music players in the cookie settings.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import type { Embed } from '../../../shared/loomwork/showcase';

defineProps<{ embed: Embed; profile?: string }>();
const loaded = ref(false);
const remember = ref(false);
let mod: typeof import('../../../shared/loomwork/analytics-browser') | undefined;
const onConsent = (e: Event) => {
  const d = (e as CustomEvent<{ category: string; choice: string }>).detail;
  if (d?.category === 'embeds') loaded.value = d.choice === 'granted';
};
onMounted(async () => {
  window.addEventListener('lw:consent', onConsent);
  mod = await import('../../../shared/loomwork/analytics-browser');
  if (mod.currentConsent('embeds') === 'granted') loaded.value = true;
});
onBeforeUnmount(() => window.removeEventListener('lw:consent', onConsent));
function load() {
  if (remember.value) mod?.setConsent('granted', 'embeds');
  loaded.value = true;
}
</script>

<template>
  <div :class="['embed', `embed-${embed.provider}`]">
    <iframe
      v-if="loaded"
      :src="embed.src"
      :title="embed.title"
      :height="embed.height"
      loading="lazy"
      allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
      referrerpolicy="strict-origin-when-cross-origin"
    ></iframe>
    <div v-else class="embed-placeholder" :style="{ minHeight: `${embed.height}px` }">
      <p class="embed-name"><strong>{{ embed.name }}</strong> player</p>
      <p class="muted">Loading it connects to {{ embed.name }}, which sets cookies. Nothing is loaded until you choose.</p>
      <p><button type="button" class="button" @click="load">Load {{ embed.name }} player</button></p>
      <label class="embed-remember"><input v-model="remember" type="checkbox" /> Always load music players on this site</label>
    </div>
    <p v-if="profile" class="embed-profile"><a :href="profile" rel="noopener" target="_blank">Open in {{ embed.name }}</a></p>
  </div>
</template>
