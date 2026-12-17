<script lang="ts">
  /**
   * The shop (spec 057). The markup comes from the shared core (#lib/loomwork/commerce-html), rendered on the
   * server; in the browser the shared controller (commerce-dom) runs the variant picker, the cart (localStorage,
   * priced through /api/commerce/quote), checkout and the order status page. `view.shop` picks it. The effect
   * re-runs when a client-side navigation brings another shop page.
   */
  import type { View } from '#lib/loomwork/types';

  let { view }: { view: Extract<View, { kind: 'shop' }> } = $props();
  let root: HTMLElement | undefined = $state();

  $effect(() => {
    const el = root;
    const { shop, demo, html } = view;
    if (!el || !html) return;
    let stop: (() => void) | undefined;
    let gone = false;
    Promise.all([import('#lib/loomwork/commerce-dom'), import('#lib/loomwork/analytics-browser')]).then(([dom, { track }]) => {
      if (gone) return;
      if (shop === 'product') stop = dom.mountProduct(el, { track });
      else if (shop === 'cart') stop = dom.mountCart(el.querySelector<HTMLElement>('[data-lw-cart]') ?? el, { demo, track });
      else if (shop === 'thanks') stop = dom.mountThanks(el.querySelector<HTMLElement>('[data-lw-thanks]') ?? el, { track });
      else stop = dom.mountCartBadges(el);
    });
    return () => {
      gone = true;
      stop?.();
    };
  });
</script>

<div bind:this={root} class="container shop-view" data-shop={view.shop}>{@html view.html}</div>
