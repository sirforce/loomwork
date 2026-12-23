<script setup lang="ts">
/** Press kit: PDF and photo ZIP downloads, press photos (each links to the full image), the tech rider and a contact. */
import { computed } from 'vue';
import { srcOf } from '../../../shared/loomwork/showcase';
import type { Img, SectionView } from '../../../shared/loomwork/types';
import LwImage from '../LwImage.vue';
import { lightboxAttrs, wrapHtmlImages } from '../../../shared/loomwork/lightbox';

const props = defineProps<{ section: SectionView }>();
const f = computed(() => props.section.fields);
const pdf = computed(() => srcOf(f.value.pdf));
const zip = computed(() => srcOf(f.value.zip));
const photos = computed(() => ((Array.isArray(f.value.photos) ? f.value.photos : []) as unknown[]).filter((p): p is Img => !!srcOf(p) && typeof p === 'object'));
// Each photo keeps its link to the full-size file (it opens in the lightbox with JavaScript, always: it is the
// press kit's own full-size link). A photo without alt text is named by its link.
const zoom = (p: Img, i: number) => ({
  ...lightboxAttrs(p, { always: true }),
  ...(!p.alt?.trim() && { 'aria-label': `Press photo ${i + 1} (full size)` }),
});
const email = computed(() => (typeof f.value.contact_email === 'string' && /^[^\s@]+@[^\s@]+$/.test(f.value.contact_email) ? f.value.contact_email : null));
</script>

<template>
  <section class="container epk">
    <header v-if="f.heading || f.intro" class="section-header">
      <h2 v-if="f.heading">{{ f.heading }}</h2>
      <p v-if="f.intro" class="lead">{{ f.intro }}</p>
    </header>
    <p v-if="pdf || zip" class="epk-downloads">
      <a v-if="pdf" class="button" :href="pdf" download="">{{ f.pdf_label || 'Press kit (PDF)' }}</a>
      <a v-if="zip" class="button button-secondary" :href="zip" download="">{{ f.zip_label || 'Press photos (ZIP)' }}</a>
    </p>
    <ul v-if="photos.length" class="epk-photos" role="list" data-lightbox-group="">
      <li v-for="(p, i) in photos" :key="p.src"><a class="lw-lightbox-link" v-bind="zoom(p, i)" target="_blank" rel="noopener"><LwImage :image="p" sizes="(min-width: 1024px) 25vw, 50vw" /><span class="visually-hidden"> (full size)</span></a></li>
    </ul>
    <div v-if="f.rider" class="prose epk-rider"><h3>Tech rider</h3><div v-html="wrapHtmlImages(f.rider)"></div></div>
    <p v-if="email">Press contact: <a :href="`mailto:${email}`">{{ email }}</a></p>
  </section>
</template>
