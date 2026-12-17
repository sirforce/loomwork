<script setup lang="ts">
/**
 * The shop (spec 057). The markup comes from the shared core (shared/loomwork/commerce-html.ts), rendered on the
 * server; once mounted, the shared browser controller (commerce-dom.ts) runs the variant picker, the cart
 * (localStorage, priced through /api/commerce/quote), checkout and the order status page. `view.shop` picks it.
 */
import { onBeforeUnmount, onMounted, ref, watch, nextTick } from 'vue';
import type { View } from '../../shared/loomwork/types';

const props = defineProps<{ view: Extract<View, { kind: 'shop' }> }>();
const root = ref<HTMLElement | null>(null);
let stop: (() => void) | undefined;

async function mount() {
  stop?.();
  stop = undefined;
  const el = root.value;
  if (!el) return;
  const [dom, { track }] = await Promise.all([import('../../shared/loomwork/commerce-dom'), import('../../shared/loomwork/analytics-browser')]);
  if (el !== root.value) return;
  const { shop, demo } = props.view;
  if (shop === 'product') stop = dom.mountProduct(el, { track });
  else if (shop === 'cart') stop = dom.mountCart(el.querySelector<HTMLElement>('[data-lw-cart]') ?? el, { demo, track });
  else if (shop === 'thanks') stop = dom.mountThanks(el.querySelector<HTMLElement>('[data-lw-thanks]') ?? el, { track });
  else stop = dom.mountCartBadges(el);
}

onMounted(mount);
// a client-side navigation between shop pages reuses this component
watch(
  () => props.view.html,
  () => nextTick(mount)
);
onBeforeUnmount(() => stop?.());
</script>

<template>
  <div ref="root" class="container shop-view" :data-shop="view.shop" v-html="view.html" />
</template>
