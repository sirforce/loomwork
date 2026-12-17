<script setup lang="ts">
/**
 * A full-bleed background video behind the page hero (autoplay, muted, loop, playsinline, poster). The server and
 * visitors who prefer reduced motion or save data get the poster only; the video is added after hydration
 * otherwise, and a button pauses it (WCAG 2.2.2).
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { heroMotionAllowed, videoSources } from '../../../shared/loomwork/showcase';
import type { Hero, SectionView } from '../../../shared/loomwork/types';
import AppLink from '../AppLink.vue';
import DemoNotice from '../DemoNotice.vue';

const props = withDefaults(defineProps<{ section: SectionView; hero: Hero; motion?: boolean }>(), { motion: false });
const f = computed(() => props.section.fields);
const sources = computed(() => videoSources(f.value));
const poster = computed(() => (f.value.poster && typeof f.value.poster === 'object' ? f.value.poster : props.hero.image));
const play = ref(props.motion);
const paused = ref(false);
const video = ref<HTMLVideoElement | null>(null);
let reduce: MediaQueryList | undefined;
const update = () => {
  const saveData = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  play.value = heroMotionAllowed({ reducedMotion: !!reduce?.matches, saveData });
};
onMounted(() => {
  reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  update();
  reduce?.addEventListener?.('change', update);
});
onBeforeUnmount(() => reduce?.removeEventListener?.('change', update));
function toggle() {
  const el = video.value;
  if (!el) return;
  if (el.paused) {
    el.play().catch(() => {});
    paused.value = false;
  } else {
    el.pause();
    paused.value = true;
  }
}
</script>

<template>
  <header class="video-hero">
    <div class="video-hero-media">
      <img v-if="poster" class="video-hero-poster" :src="poster.src" alt="" :width="poster.width" :height="poster.height" fetchpriority="high" decoding="async" />
      <video v-if="play && sources.length" ref="video" class="video-hero-video" autoplay muted loop playsinline preload="metadata" :poster="poster?.src" aria-hidden="true" tabindex="-1">
        <source v-for="s in sources" :key="s.src" :src="s.src" :type="s.type" :media="s.media" />
      </video>
    </div>
    <div class="container video-hero-inner">
      <p v-if="f.eyebrow" class="video-hero-eyebrow">{{ f.eyebrow }}</p>
      <h1>{{ hero.title }}</h1>
      <p v-if="hero.subtitle" class="lead">{{ hero.subtitle }}</p>
      <p v-if="hero.actions.length" class="actions">
        <AppLink v-for="(a, i) in hero.actions" :key="a.href" :href="a.href" :class="['button', { 'button-secondary': i > 0 }]">{{ a.label }}</AppLink>
      </p>
      <DemoNotice :text="hero.notice" />
      <p v-if="f.caption || poster?.alt" class="visually-hidden">{{ f.caption || poster?.alt }}</p>
    </div>
    <button v-if="play && sources.length" type="button" class="video-hero-toggle" :aria-pressed="paused" @click="toggle">
      {{ paused ? 'Play background video' : 'Pause background video' }}
    </button>
  </header>
</template>
