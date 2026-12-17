<script setup lang="ts">
/**
 * Video case studies: poster cards with the event and venue type; a card opens its film in a lightbox (<dialog>).
 * Without JavaScript the card links to the video file.
 */
import { computed, ref } from 'vue';
import { srcOf } from '../../../shared/loomwork/showcase';
import type { SectionView } from '../../../shared/loomwork/types';
import LwImage from '../LwImage.vue';
import { wrapHtmlImages } from '../../../shared/loomwork/lightbox';

const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const studies = computed(() => ((f.value.studies ?? []) as Array<Record<string, any>>).filter((s) => s && typeof s === 'object'));
const human = (s: unknown) => (typeof s === 'string' ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '');
const dialog = ref<HTMLDialogElement | null>(null);
const open = ref<Record<string, any> | null>(null);
function show(e: MouseEvent, s: Record<string, any>) {
  if (!dialog.value?.showModal) return;
  e.preventDefault();
  open.value = s;
  dialog.value.showModal();
}
</script>

<template>
  <section class="container case-studies">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <ul class="case-grid" role="list" data-lightbox-group="">
      <li v-for="s in studies" :id="s.__anchor ?? undefined" :key="s.slug ?? s.title" class="case">
        <a v-if="srcOf(s.video_mp4)" class="case-play" :href="srcOf(s.video_mp4)" :aria-label="`Play the film: ${s.title}`" @click="show($event, s)">
          <LwImage v-if="s.image" :image="s.image" class="case-image" sizes="(min-width: 1024px) 50vw, 100vw" />
          <span class="case-play-icon" aria-hidden="true">▶</span>
        </a>
        <LwImage v-else-if="s.image" :image="s.image" class="case-image" sizes="(min-width: 1024px) 50vw, 100vw" lightbox />
        <div class="case-body">
          <p class="case-subtitle muted">{{ [human(s.event_type), s.venue_type, s.venue_name].filter(Boolean).join(' · ') }}</p>
          <h3>{{ s.title }}</h3>
          <p v-if="s.summary">{{ s.summary }}</p>
          <details v-if="s.story"><summary>The story</summary><div class="prose" v-html="wrapHtmlImages(s.story)"></div></details>
        </div>
      </li>
    </ul>
    <dialog ref="dialog" class="lightbox" :aria-label="open?.title ?? 'Video'" @close="open = null">
      <template v-if="open">
        <!-- The case-study films are silent: no speech to caption -->
        <video :src="srcOf(open.video_mp4)" :poster="srcOf(open.image)" controls autoplay playsinline preload="metadata"></video>
        <p class="lightbox-caption">{{ open.title }}</p>
      </template>
      <button type="button" class="lightbox-close button button-secondary" @click="dialog?.close()">Close</button>
    </dialog>
  </section>
</template>
