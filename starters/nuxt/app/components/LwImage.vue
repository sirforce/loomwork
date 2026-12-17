<script setup lang="ts">
import { computed } from 'vue';
import { lightboxable, lightboxAttrs, type LightboxLinkOptions } from '../../shared/loomwork/lightbox';
import type { Img } from '../../shared/loomwork/types';

/**
 * An image with intrinsic size (no layout shift), alt text, and lazy loading unless `eager`. With `lightbox`, an
 * eligible image (alt text, not tiny; see shared/loomwork/lightbox.ts) is wrapped in a link to its full size that
 * the lightbox opens. Never set it on an image that is already inside a link.
 */
const props = withDefaults(
  defineProps<{ image: Img; eager?: boolean; sizes?: string; class?: string; lightbox?: boolean | LightboxLinkOptions }>(),
  {
    eager: false,
    sizes: '(min-width: 1024px) 50vw, 100vw',
    lightbox: false,
  }
);
const zoom = computed(() => {
  if (!props.lightbox) return null;
  const opts = props.lightbox === true ? {} : props.lightbox;
  return lightboxable(props.image, opts) ? lightboxAttrs(props.image, opts) : null;
});
</script>

<template>
  <a v-if="zoom" class="lw-lightbox-link" v-bind="zoom"
    ><img
      :src="image.src"
      :alt="image.alt"
      :width="image.width"
      :height="image.height"
      :sizes="sizes"
      :loading="eager ? 'eager' : 'lazy'"
      :fetchpriority="eager ? 'high' : undefined"
      decoding="async"
      :class="$props.class"
  /></a>
  <img
    v-else
    :src="image.src"
    :alt="image.alt"
    :width="image.width"
    :height="image.height"
    :sizes="sizes"
    :loading="eager ? 'eager' : 'lazy'"
    :fetchpriority="eager ? 'high' : undefined"
    decoding="async"
    :class="$props.class"
  />
</template>
