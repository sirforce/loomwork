/**
 * Starts the image lightbox (shared/loomwork/lightbox.ts) once in the browser, and re-scans the page after each
 * client-side navigation so new images are checked. Without JavaScript, the links open the full images.
 */
import { nextTick } from 'vue';
import { mountLightbox, scanLightbox } from '../../shared/loomwork/lightbox';

export default defineNuxtPlugin((nuxtApp) => {
  mountLightbox();
  // After the new page is in the DOM.
  nuxtApp.hook('page:finish', () => nextTick(() => scanLightbox()));
});
