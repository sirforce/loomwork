<script setup lang="ts">
import { computed } from 'vue';
import { galleryCaption } from '../../../shared/loomwork/lightbox';
import type { Img, SectionView } from '../../../shared/loomwork/types';
import LwImage from '../LwImage.vue';
const props = defineProps<{ section: SectionView }>();
// Every image opens in the lightbox, whatever its alt text, and the gallery is one group; each has a caption.
const images = computed(() => (props.section.fields.images ?? []) as Img[]);
const caption = (img: Img, i: number) => galleryCaption(img.alt, props.section.fields.heading, i, images.value.length);
</script>

<template>
  <section class="container">
    <h2 v-if="section.fields.heading">{{ section.fields.heading }}</h2>
    <figure class="gallery">
      <div class="gallery-grid" data-lightbox-group="">
        <LwImage v-for="(img, i) in images" :key="i" :image="img" sizes="(min-width: 640px) 33vw, 100vw" :lightbox="{ gallery: true, caption: caption(img, i) }" />
      </div>
      <figcaption v-if="section.fields.caption">{{ section.fields.caption }}</figcaption>
    </figure>
  </section>
</template>
