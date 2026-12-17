<script setup lang="ts">
/** A playlist of mix previews. Play hands the whole list to the persistent player (shared/loomwork/player). */
import { computed } from 'vue';
import { formatTime } from '../../../shared/loomwork/player';
import { trackFromMix, type SectionContext } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import { usePlayer } from '../../composables/usePlayer';
import AppLink from '../AppLink.vue';
import LwImage from '../LwImage.vue';
import Waveform from '../Waveform.vue';

const props = withDefaults(defineProps<{ section: SectionView; ctx?: SectionContext }>(), { ctx: () => ({}) });
const f = computed(() => props.section.fields);
const items = computed(() =>
  ((f.value.mixes ?? []) as Array<Record<string, any>>)
    .filter((m) => m && typeof m === 'object')
    .flatMap((m) => {
      const track = trackFromMix(m, props.ctx.siteName);
      return track ? [{ mix: m, track }] : [];
    })
);
const { state, dispatch } = usePlayer();
const current = computed(() => state.value.queue[state.value.index]?.src);
const playing = (src: string) => current.value === src && (state.value.status === 'playing' || state.value.status === 'loading');
function play(i: number) {
  const t = items.value[i]!.track;
  if (current.value === t.src) dispatch({ type: 'toggle' });
  else dispatch({ type: 'load', queue: items.value.map((x) => x.track), index: i });
}
</script>

<template>
  <section class="container mix-list">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <ol class="mixes" role="list">
      <li v-for="({ mix: m, track: t }, i) in items" :id="m.__anchor ?? undefined" :key="t.src" :class="['mix', { 'mix-current': current === t.src }]">
        <LwImage v-if="m.cover_image" :image="{ ...m.cover_image, alt: '' }" class="mix-cover" sizes="96px" />
        <button type="button" class="mix-play" :aria-pressed="playing(t.src)" :aria-label="`${playing(t.src) ? 'Pause' : 'Play'} ${t.title}`" @click="play(i)">
          <span aria-hidden="true">{{ playing(t.src) ? '❚❚' : '▶' }}</span>
        </button>
        <div class="mix-body">
          <h3 class="mix-title">{{ t.title }}</h3>
          <p class="mix-meta muted">
            <span v-if="m.mood">{{ m.mood }}</span>
            <span v-if="m.bpm">{{ m.bpm }} BPM</span>
            <span v-if="t.duration">{{ formatTime(t.duration) }}</span>
          </p>
          <p v-if="m.summary" class="mix-summary">{{ m.summary }}</p>
          <Waveform :levels="t.waveform ?? []" :progress="current === t.src && state.duration ? state.position / state.duration : 0" />
        </div>
      </li>
    </ol>
    <p v-if="f.cta_url && f.cta_label"><AppLink class="button button-secondary" :href="f.cta_url">{{ f.cta_label }}</AppLink></p>
  </section>
</template>
