<script setup lang="ts">
/** Theme-night cards: image, name, tagline, description and a button that plays the night's sample mix. */
import { computed } from 'vue';
import { trackFromMix, type SectionContext } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import { usePlayer } from '../../composables/usePlayer';
import LwImage from '../LwImage.vue';

const props = withDefaults(defineProps<{ section: SectionView; ctx?: SectionContext }>(), { ctx: () => ({}) });
const f = computed(() => props.section.fields);
const nights = computed(() =>
  ((f.value.nights ?? []) as Array<Record<string, any>>)
    .filter((n) => n && typeof n === 'object')
    .map((n) => {
      const mix = n.mix && typeof n.mix === 'object' ? n.mix : null;
      return { n, mix, track: mix ? trackFromMix(mix, props.ctx.siteName) : null };
    })
);
const { state, dispatch } = usePlayer();
const current = computed(() => state.value.queue[state.value.index]?.src);
const isPlaying = (src?: string) => !!src && current.value === src && (state.value.status === 'playing' || state.value.status === 'loading');
function play(track: NonNullable<ReturnType<typeof trackFromMix>>) {
  if (current.value === track.src) dispatch({ type: 'toggle' });
  else dispatch({ type: 'load', queue: [track] });
}
</script>

<template>
  <section class="container theme-nights">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <ul class="theme-grid" role="list" data-lightbox-group="">
      <li v-for="{ n, mix, track } in nights" :id="n.__anchor ?? undefined" :key="n.slug ?? n.name" class="theme-card">
        <LwImage v-if="n.image" :image="n.image" class="theme-image" sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw" lightbox />
        <div class="theme-body">
          <h3>{{ n.name }}</h3>
          <p v-if="n.tagline" class="theme-tagline">{{ n.tagline }}</p>
          <p v-if="n.description" class="muted">{{ n.description }}</p>
          <p v-if="mix && track">
            <button type="button" class="button button-secondary" :aria-pressed="isPlaying(track.src)" @click="play(track)">
              {{ isPlaying(track.src) ? 'Pause' : 'Play' }} the sample mix: {{ mix.title }}
            </button>
          </p>
        </div>
      </li>
    </ul>
  </section>
</template>
