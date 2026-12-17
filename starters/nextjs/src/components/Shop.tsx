'use client';

import { useEffect, useRef } from 'react';
import { track } from '@/lib/loomwork/analytics-client';
import { mountCart, mountCartBadges, mountProduct, mountThanks } from '@/lib/loomwork/commerce-dom';

/**
 * Commerce (spec 057). The markup comes from the shared core (`commerce-html.ts`), rendered on the server; the
 * shared browser controller (`commerce-dom.ts`) then runs the variant picker, the cart (localStorage, quoted through
 * /api/commerce/quote) and checkout. `kind` picks the controller.
 */
export function ShopView({ html, kind, demo = false }: { html: string; kind: 'list' | 'product' | 'cart' | 'thanks'; demo?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const opts = { track };
    if (kind === 'product') return mountProduct(el, opts);
    if (kind === 'cart') return mountCart(el.querySelector<HTMLElement>('[data-lw-cart]') ?? el, { ...opts, demo });
    if (kind === 'thanks') return mountThanks(el.querySelector<HTMLElement>('[data-lw-thanks]') ?? el, opts);
    return mountCartBadges(el);
  }, [kind, demo, html]);
  return <div ref={ref} className="container shop-view" dangerouslySetInnerHTML={{ __html: html }} suppressHydrationWarning />;
}

/** The header's cart count (every `[data-lw-cart-count]` on the page). */
export function CartBadges() {
  useEffect(() => mountCartBadges(document), []);
  return null;
}
