<script lang="ts">
  /**
   * An image with intrinsic size (no layout shift), alt text, and lazy loading unless `eager`. With `lightbox`, an
   * eligible image (alt text, not tiny; see #lib/loomwork/lightbox) is wrapped in a link to its full size that the
   * lightbox opens. Never set it on an image that is already inside a link.
   */
  import { lightboxable, lightboxAttrs, type LightboxLinkOptions } from '#lib/loomwork/lightbox';
  import type { Img } from '#lib/loomwork/types';

  let {
    image,
    eager = false,
    sizes = '(min-width: 1024px) 50vw, 100vw',
    class: className = '',
    lightbox = false,
  }: { image: Img; eager?: boolean; sizes?: string; class?: string; lightbox?: boolean | LightboxLinkOptions } = $props();
  const zoom = $derived.by(() => {
    if (!lightbox) return null;
    const opts = lightbox === true ? {} : lightbox;
    return lightboxable(image, opts) ? lightboxAttrs(image, opts) : null;
  });
</script>

{#snippet img()}<img
    src={image.src}
    alt={image.alt}
    width={image.width}
    height={image.height}
    {sizes}
    loading={eager ? 'eager' : 'lazy'}
    fetchpriority={eager ? 'high' : undefined}
    decoding="async"
    class={className || undefined}
  />{/snippet}

{#if zoom}<a class="lw-lightbox-link" {...zoom}>{@render img()}</a>{:else}{@render img()}{/if}
