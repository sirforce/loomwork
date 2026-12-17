<script setup lang="ts">
/**
 * The persistent player bar (spec 059). Lives in app.vue, outside <NuxtPage>, so it keeps playing across
 * client-side navigation. One <audio> element follows the player store (shared/loomwork/player); the store follows
 * the element's events. Keyboard: every control is a button or a range input; Media Session API for the OS controls.
 */
import { computed, ref, watch } from 'vue';
import { formatTime, mediaSessionMetadata } from '../../shared/loomwork/player';
import { usePlayer } from '../composables/usePlayer';
import Waveform from './Waveform.vue';

const props = withDefaults(defineProps<{ siteName?: string }>(), { siteName: '' });
const audio = ref<HTMLAudioElement | null>(null);
const { state, dispatch } = usePlayer();
const track = computed(() => state.value.queue[state.value.index]);
const busy = computed(() => state.value.status === 'playing' || state.value.status === 'loading');
let lastSeek = 0;

// Follow the store: source, play/pause, seeks.
watch([state, audio], () => {
  const el = audio.value;
  const s = state.value;
  const t = track.value;
  if (!el || !t) return;
  if (el.getAttribute('src') !== t.src) {
    el.src = t.src;
    el.load();
  }
  if (s.status === 'loading') el.play().catch(() => dispatch({ type: 'media', event: 'pause' }));
  else if (s.status === 'paused' && !el.paused) el.pause();
  if (s.seekRequest !== lastSeek) {
    lastSeek = s.seekRequest;
    if (Number.isFinite(s.position)) el.currentTime = s.position;
  }
  // The operating system's media controls
  const ms = navigator.mediaSession;
  if (!ms || typeof MediaMetadata === 'undefined') return;
  ms.metadata = new MediaMetadata(mediaSessionMetadata(t, props.siteName));
  ms.playbackState = busy.value ? 'playing' : 'paused';
  const set = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      /* not supported */
    }
  };
  set('play', () => dispatch({ type: 'play' }));
  set('pause', () => dispatch({ type: 'pause' }));
  set('previoustrack', () => dispatch({ type: 'prev' }));
  set('nexttrack', s.index < s.queue.length - 1 ? () => dispatch({ type: 'next' }) : null);
  set('seekto', (d) => d.seekTime !== undefined && dispatch({ type: 'seek', position: d.seekTime }));
});

const media = (event: 'playing' | 'pause' | 'ended' | 'error') => () => dispatch({ type: 'media', event });
const time = () => audio.value && dispatch({ type: 'time', position: audio.value.currentTime, duration: audio.value.duration });
const seek = (e: Event) => dispatch({ type: 'seek', position: Number((e.target as HTMLInputElement).value) });
function close() {
  audio.value?.pause();
  dispatch({ type: 'close' });
}
</script>

<template>
  <audio ref="audio" preload="none" @playing="media('playing')()" @pause="media('pause')()" @ended="media('ended')()" @error="media('error')()" @timeupdate="time" @loadedmetadata="time"></audio>
  <section v-if="track" class="lw-player" aria-label="Audio player">
    <div class="container lw-player-inner">
      <img v-if="track.cover" class="lw-player-cover" :src="track.cover" alt="" width="48" height="48" />
      <p class="lw-player-title">
        <strong>{{ track.title }}</strong>
        <span v-if="track.artist" class="muted">{{ track.artist }}</span>
      </p>
      <div class="lw-player-controls">
        <button type="button" class="lw-player-btn" aria-label="Previous track or restart" @click="dispatch({ type: 'prev' })">⏮</button>
        <button type="button" class="lw-player-btn lw-player-main" :aria-label="busy ? 'Pause' : 'Play'" @click="dispatch({ type: 'toggle' })">{{ busy ? '❚❚' : '▶' }}</button>
        <button type="button" class="lw-player-btn" :disabled="state.index >= state.queue.length - 1" aria-label="Next track" @click="dispatch({ type: 'next' })">⏭</button>
      </div>
      <div class="lw-player-scrub">
        <Waveform :levels="track.waveform ?? []" :progress="state.duration ? state.position / state.duration : 0" />
        <input
          type="range"
          min="0"
          :max="Math.max(1, Math.round(state.duration))"
          step="1"
          :value="Math.round(state.position)"
          aria-label="Seek"
          :aria-valuetext="`${formatTime(state.position)} of ${formatTime(state.duration)}`"
          @input="seek"
        />
      </div>
      <p class="lw-player-time muted" aria-hidden="true">{{ formatTime(state.position) }} / {{ formatTime(state.duration) }}</p>
      <button type="button" class="lw-player-btn" aria-label="Close the player" @click="close">✕</button>
    </div>
    <p class="visually-hidden" aria-live="polite">{{ state.status === 'error' ? state.error : `Now playing: ${track.title}` }}</p>
  </section>
</template>
