/**
 * Motion sections in the shared core (spec 059): the pure scroll, frame, preload and counter maths, the colour →
 * variant mapping, the view models built from the Volta sample set, the markup (no-JS content, accessibility) and
 * the reduced-motion rules in the stylesheet. Identical in the Next.js and Astro starters.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  colourLink,
  easeOut,
  formatCounter,
  frameIndex,
  scrubLock,
  isMotionSection,
  leadsWithMotionHero,
  MOTION_SECTIONS,
  nearestLoaded,
  parallaxShift,
  preloadOrder,
  trackProgress,
  variantsForOption,
  viewProgress,
  type MotionSectionView,
} from '@/lib/loomwork/motion';
import { motionSectionHtml } from '@/lib/loomwork/motion-html';
import { mountMotion } from '@/lib/loomwork/motion-dom';
import { sectionsOf, type SectionView } from '@/lib/loomwork/content';
import { applyDemo, demoLink } from '@/lib/loomwork/demo';
import { buildPageModel } from '@/lib/loomwork/page-model';
import { resolveRoute } from '@/lib/loomwork/routing';
import { fixture } from '../fixtures';

describe('scroll and frame maths', () => {
  it('measures progress through a pinned track', () => {
    // a 2000 px track in an 800 px viewport travels 1200 px
    expect(trackProgress(100, 2000, 800)).toBe(0);
    expect(trackProgress(0, 2000, 800)).toBe(0);
    expect(trackProgress(-600, 2000, 800)).toBe(0.5);
    expect(trackProgress(-1200, 2000, 800)).toBe(1);
    expect(trackProgress(-5000, 2000, 800)).toBe(1);
    // below a 72 px sticky header
    expect(trackProgress(72, 2000, 800, 72)).toBe(0);
    expect(trackProgress(72 - 1272, 2000, 800, 72)).toBe(1);
    // no taller than the viewport: before or after
    expect(trackProgress(10, 500, 800)).toBe(0);
    expect(trackProgress(-10, 500, 800)).toBe(1);
  });

  it('measures progress through the viewport', () => {
    expect(viewProgress(800, 400, 800)).toBe(0);
    expect(viewProgress(-400, 400, 800)).toBe(1);
    expect(viewProgress(200, 400, 800)).toBe(0.5);
  });

  it('maps progress to frames, clamped, first to last', () => {
    expect(frameIndex(0, 36)).toBe(0);
    expect(frameIndex(1, 36)).toBe(35);
    expect(frameIndex(0.5, 36)).toBe(18);
    expect(frameIndex(-2, 36)).toBe(0);
    expect(frameIndex(7, 36)).toBe(35);
    expect(frameIndex(Number.NaN, 36)).toBe(0);
    expect(frameIndex(0.7, 1)).toBe(0);
    expect(frameIndex(0.7, 0)).toBe(0);
  });

  it('scroll scrubbing yields to the slider until the visitor scrolls on or the section leaves', () => {
    const lock = scrubLock();
    expect(lock.scrolls(0.4)).toBe(true);
    lock.hold(0.4); // the visitor moved the slider (keyboard or pointer)
    expect(lock.scrolls(0.4)).toBe(false);
    expect(lock.scrolls(0.45)).toBe(false); // a nudge (or the focus scrolling it into view) doesn't take it back
    expect(lock.scrolls(0.6)).toBe(true); // scrolled on through the track: scroll drives the frames again
    expect(lock.scrolls(0.61)).toBe(true);
    lock.hold(1);
    expect(lock.scrolls(1)).toBe(false); // past the track, progress stays 1: the chosen frame stays
    lock.release(); // the section left the viewport
    expect(lock.scrolls(1)).toBe(true);
  });

  it('while the slider has keyboard focus, scrolling never moves the frame (focus scrolls it into view smoothly)', () => {
    const lock = scrubLock();
    lock.focus();
    expect(lock.scrolls(0.1)).toBe(false);
    expect(lock.scrolls(0.9)).toBe(false); // however far the smooth scroll to the focused slider goes
    lock.blur();
    expect(lock.scrolls(0.9)).toBe(true);
    lock.focus();
    lock.release(); // leaving the viewport doesn't end keyboard use; blur does
    expect(lock.scrolls(0.2)).toBe(false);
  });

  it('preloads coarse to fine, every frame exactly once', () => {
    const order = preloadOrder(36);
    expect(order.slice(0, 5)).toEqual([0, 8, 16, 24, 32]);
    expect([...order].sort((a, b) => a - b)).toEqual(Array.from({ length: 36 }, (_, i) => i));
    expect(new Set(order).size).toBe(36);
    expect(preloadOrder(3)).toEqual([0, 2, 1]);
    expect(preloadOrder(0)).toEqual([]);
  });

  it('shows the nearest loaded frame while the rest download', () => {
    expect(nearestLoaded(5, new Set([0, 8]), 36)).toBe(8);
    expect(nearestLoaded(4, new Set([0, 8]), 36)).toBe(0);
    expect(nearestLoaded(9, [true, false, false], 3)).toBe(0);
    expect(nearestLoaded(3, new Set<number>(), 10)).toBe(-1);
  });

  it('formats counters with fixed decimals, grouping, prefix and unit, eased', () => {
    expect(formatCounter(120, { suffix: 'km' })).toBe('120 km');
    expect(formatCounter(21.4, { decimals: 1, suffix: 'kg' })).toBe('21.4 kg');
    expect(formatCounter(21.4, { decimals: 1, suffix: 'kg' }, 0)).toBe('0.0 kg');
    expect(formatCounter(3290, { prefix: '$' })).toBe('$3,290');
    expect(formatCounter(30000, { locale: 'de' })).toBe('30.000');
    expect(formatCounter(100, {}, 0.5)).toBe(String(Math.round(100 * easeOut(0.5))));
    expect(easeOut(0)).toBe(0);
    expect(easeOut(1)).toBe(1);
    expect(easeOut(2)).toBe(1);
  });

  it('shifts far layers more than near ones', () => {
    expect(parallaxShift(100, 0)).toBe(50);
    expect(parallaxShift(100, 1)).toBe(0);
    expect(parallaxShift(100, 0.8)).toBe(10);
    expect(parallaxShift(-50, 0)).toBe(0);
  });

  it('knows its section types', () => {
    expect(MOTION_SECTIONS).toHaveLength(8);
    expect(isMotionSection('exploded_view')).toBe(true);
    expect(isMotionSection('rich_text')).toBe(false);
  });

  it('does nothing outside the browser', () => {
    expect(typeof mountMotion()).toBe('function');
  });
});

describe('colour switcher → variants', () => {
  const variants = [
    { sku: 'A-S', price: 15000, currency: 'USD', options: [{ name: 'Colour', value: 'Ember' }, { name: 'Size', value: 'S' }] },
    { sku: 'A-M', price: 14000, currency: 'USD', options: [{ name: 'Colour', value: 'Ember' }, { name: 'Size', value: 'M' }] },
    { sku: 'B-S', price: 15000, currency: 'USD', options: [{ name: 'colour', value: 'moss' }, { name: 'Size', value: 'S' }] },
    { price: 1, options: [{ name: 'Colour', value: 'Ember' }] },
  ];

  it('finds a colour’s variants in catalog order, ignoring case', () => {
    expect(variantsForOption(variants, 'Colour', 'Ember').map((v) => v.sku)).toEqual(['A-S', 'A-M']);
    expect(variantsForOption(variants, 'colour', 'MOSS').map((v) => v.sku)).toEqual(['B-S']);
    expect(variantsForOption(variants, 'Colour', 'Glacier')).toEqual([]);
    expect(variantsForOption(null, 'Colour', 'Ember')).toEqual([]);
  });

  it('deep-links to the product page with ?sku=', () => {
    expect(colourLink('volta-one-deposit', 'VOLTA-ONE-EMB-S', 'Pre-order in Ember')).toEqual({ href: '/shop/volta-one-deposit?sku=VOLTA-ONE-EMB-S', label: 'Pre-order in Ember' });
    expect(colourLink('x y', null, 'Buy').href).toBe('/shop/x%20y');
  });
});

describe('Volta sections', () => {
  const f = fixture('volta');
  const ctx = { index: f.index, locale: 'en' };
  const page = (slug: string) => f.pages.find((p) => p.slug === slug)!;
  const sections = (slug: string) => sectionsOf(ctx, page(slug).fields as Record<string, unknown>);
  const find = <T extends MotionSectionView['type']>(slug: string, type: T) => sections(slug).find((s) => s.type === type) as Extract<MotionSectionView, { type: T }>;
  const html = (s: SectionView) => motionSectionHtml(s as MotionSectionView);

  it('uses every motion section type across the site', () => {
    const used = new Set(['home', 'design', 'specs', 'gallery', 'pre-order'].flatMap((p) => sections(p).map((s) => s.type)));
    for (const t of MOTION_SECTIONS) expect(used, t).toContain(t);
  });

  it('parallax hero: leads the home page with the h1 and layers back to front', () => {
    const all = sections('home');
    expect(leadsWithMotionHero(all)).toBe(true);
    const hero = find('home', 'parallax_hero');
    expect(hero.level).toBe(1);
    expect(hero.layers.map((l) => l.role)).toEqual(['background', 'midground', 'foreground', 'subject']);
    const out = html(hero);
    expect(out).toContain('class="section section--parallax_hero lw-motion lw-hero"');
    expect(out).toContain('<h1 class="lw-hero__heading">Volta One. The electric bike drawn in one line.</h1>');
    // scenery is decorative; the bike has alt text and swaps with the colour switcher
    expect(out.match(/alt=""/g)).toHaveLength(3);
    expect(out).toMatch(/<img class="lw-hero__layer lw-hero__layer--subject"[^>]+alt="The Volta One electric bike in Ember[^"]*"[^>]+data-lw-colour-swap/);
    expect(out).toContain('href="/pre-order"');
    // a parallax hero further down the page is not the page's h1
    const second = sectionsOf(ctx, { sections: [{ type: 'rich_text', fields: { body: '<p>x</p>' } }, (page('home').fields as { sections: unknown[] }).sections[0]] } as Record<string, unknown>);
    expect(leadsWithMotionHero(second)).toBe(false);
    expect(html(second[1]!)).toContain('<h2 class="lw-hero__heading">');
  });

  it('pinned sequence: every step readable in order, images inline for no-JS', () => {
    const s = find('design', 'pinned_sequence');
    expect(s.steps.map((x) => x.title)).toEqual(['Sketch', 'Blueprint', 'Prototype', 'Production']);
    const out = html(s);
    expect(out).toContain('<ol class="lw-pinned__steps" role="list" data-lightbox-group>');
    expect(out).toContain('<div class="lw-pinned__stage" aria-hidden="true">');
    // the inline images enlarge (as one group); the stage's decorative copies don't
    expect(out.match(/<figure class="lw-pinned__inline"><a class="lw-lightbox-link" href="[^"]+" data-lightbox="auto" aria-label="Enlarge image: [^"]+"[^>]*><img[^>]+alt="[^"]+"/g)).toHaveLength(4);
    expect(out).not.toMatch(/data-lightbox[^>]*><img class="lw-pinned__img/);
  });

  it('exploded view: aligned layers, labels and a parts list for screen readers', () => {
    const s = find('home', 'exploded_view');
    expect(s.layers).toHaveLength(6);
    const out = html(s);
    expect(out).toContain('style="aspect-ratio:1400 / 960"');
    expect(out).toMatch(/<img class="lw-exploded__layer"[^>]+alt=""[^>]+style="--dx:-10.3%;--dy:0%" aria-hidden="true">/);
    // interactive already: no lightbox
    expect(out).not.toContain('data-lightbox');
    expect(out).toContain('<dl class="lw-exploded__parts"><div><dt>Rear wheel</dt>');
    expect(out).toMatch(/<span class="lw-exploded__label" style="--x:[\d.]+%;--y:[\d.]+%;--dx:[-\d.]+%;--dy:[-\d.]+%" aria-hidden="true">Battery<\/span>/);
  });

  it('image sequence: a poster with alt text, a keyboard slider and the frame list', () => {
    const s = find('home', 'image_sequence');
    expect(s.frames).toHaveLength(36);
    expect([s.width, s.height]).toEqual([960, 600]);
    const out = html(s);
    expect(out).toMatch(/<img class="lw-sequence__poster" src="[^"]+spin-01\.webp" alt="The Volta One in Ember turning a full circle[^"]*" width="960" height="600"/);
    expect(out).toContain('<canvas class="lw-sequence__canvas" width="960" height="600" aria-hidden="true">');
    expect(out).toMatch(/<input type="range" min="0" max="35" value="0" step="1" data-lw-frame aria-label="[^"]+">/);
    const frames = JSON.parse(out.match(/<script type="application\/json" data-lw-frames>(.*?)<\/script>/)![1]!);
    expect(frames).toEqual(s.frames);
  });

  it('counters: the final values are in the HTML (no JavaScript needed to read them)', () => {
    const s = find('home', 'counters');
    expect(s.items.map((i) => i.text)).toEqual(['120 km', '32 km/h', '21.4 kg', '85 Nm']);
    const out = html(s);
    expect(out).toContain('<dt>Range in Eco</dt><dd><span class="lw-counter__value" style="--chars:6" data-value="120" data-decimals="0" data-suffix="km">120 km</span>');
  });

  it('story band: every moment in order, as a keyboard-scrollable region', () => {
    const s = find('design', 'story_band');
    expect(s.moments.map((m) => m.year)).toEqual(['2023', '2024', '2024', '2025', '2026', '2026']);
    const out = html(s);
    expect(out).toContain('<div class="lw-band__viewport" tabindex="0" role="region" aria-label="Three years, one line">');
    expect(out).toContain('<li class="lw-band__item" id="a-line-on-a-delivery-note">');
    // its photos enlarge and browse together
    expect(out).toContain('<ol class="lw-band__list" role="list" data-lightbox-group>');
    expect(out.match(/<figure class="lw-band__media"><a class="lw-lightbox-link"/g)?.length).toBe(s.moments.filter((m) => m.image).length);
  });

  it('colour switcher: one radio per colourway, bound to its pre-order variant', () => {
    const s = find('pre-order', 'colour_switcher');
    expect(s.colourways.map((c) => [c.name, c.sku, c.link.href])).toEqual([
      ['Ember', 'VOLTA-ONE-EMB-S', '/shop/volta-one-deposit?sku=VOLTA-ONE-EMB-S'],
      ['Graphite', 'VOLTA-ONE-GRA-S', '/shop/volta-one-deposit?sku=VOLTA-ONE-GRA-S'],
      ['Glacier', 'VOLTA-ONE-GLA-S', '/shop/volta-one-deposit?sku=VOLTA-ONE-GLA-S'],
      ['Moss', 'VOLTA-ONE-MOS-S', '/shop/volta-one-deposit?sku=VOLTA-ONE-MOS-S'],
    ]);
    expect(s.colourways[0]!.price).toBe('$150.00');
    expect(s.colourways[0]!.link.label).toBe('Pre-order in Ember');
    const out = html(s);
    expect(out).toContain('<fieldset class="lw-colours__swatches"><legend>Colour</legend>');
    expect(out.match(/type="radio"/g)).toHaveLength(4);
    expect(out).toMatch(/value="ember" data-i="0" checked data-href="\/shop\/volta-one-deposit\?sku=VOLTA-ONE-EMB-S"/);
    expect(out).toContain('data-hero="');
    expect(out).toContain('<a class="button button--primary" href="/shop/volta-one-deposit?sku=VOLTA-ONE-EMB-S" data-lw-colour-link>Pre-order in Ember</a>');
    // only the shown render has alt text
    expect(out.match(/class="lw-colours__img"[^>]+\salt="[^"]+"/g)).toHaveLength(1);
    expect(out).not.toContain('data-lightbox');
  });

  it('feature spotlight: linked cards with their key figure', () => {
    const s = find('home', 'feature_spotlight');
    expect(s.cards[0]).toMatchObject({ title: 'Mid-drive motor', href: '/features/mid-drive-motor', stat: '85 Nm', statLabel: 'of torque' });
    expect(html(s)).toContain('<h3><a href="/features/mid-drive-motor">Mid-drive motor</a></h3>');
    // a linked card's image is part of the link's card, not a lightbox
    expect(html(s)).not.toContain('data-lightbox');
    const unlinked = { ...s, cards: s.cards.map((c) => ({ ...c, href: null })) };
    expect(html(unlinked)).toContain('<a class="lw-lightbox-link"');
  });

  it('on the demo site, keeps form links and marks the switcher (it sells) but not the hero', async () => {
    const built = await buildPageModel(f.index, resolveRoute(f.index, '/')!, f.ds);
    const m = applyDemo(built!, { ...f.index, commerce: true } as typeof f.index);
    if (m.view !== 'landing') throw new Error('expected a landing page');
    expect(m.sections.find((s) => s.type === 'parallax_hero')!.demoNotice).toBeFalsy();
    expect(m.sections.find((s) => s.type === 'colour_switcher')!.demoNotice).toBe(true);
    expect(demoLink({ href: '/forms/book-test-ride', label: 'Book a test ride' }, f.index).href).toBe('/forms/book-test-ride');
    expect(demoLink({ href: '/somewhere-else', label: 'Book a test ride' }, f.index).href).toBe('/demo');
  });
});

describe('stylesheet: motion only when motion is welcome', () => {
  const css = readFileSync(resolve(__dirname, '..', '..', 'src', 'styles', 'globals.css'), 'utf8');

  /** The at-rule preludes enclosing each occurrence of `needle`. */
  function contexts(needle: RegExp): string[][] {
    const out: string[][] = [];
    const stack: string[] = [];
    let start = 0;
    for (let i = 0; i < css.length; i++) {
      const ch = css[i];
      if (ch === '{') {
        stack.push(css.slice(start, i).trim());
        start = i + 1;
      } else if (ch === '}') {
        stack.pop();
        start = i + 1;
      } else if (ch === ';') {
        const decl = css.slice(start, i + 1);
        if (needle.test(decl)) out.push([...stack]);
        start = i + 1;
      }
    }
    return out;
  }
  const motionOk = (ctx: string[]) => ctx.some((c) => /prefers-reduced-motion:\s*no-preference/.test(c));

  it('every scroll-driven animation, pinned stage and word reveal is inside prefers-reduced-motion: no-preference', () => {
    for (const re of [/animation-timeline/, /animation:\s*lw-/, /view-timeline/]) {
      const found = contexts(re);
      expect(found.length, String(re)).toBeGreaterThan(0);
      for (const c of found) expect(motionOk(c), `${re} in ${c.join(' > ')}`).toBe(true);
    }
    const sticky = contexts(/position:\s*sticky/).filter((c) => c.some((s) => /\.lw-/.test(s)));
    expect(sticky.length).toBeGreaterThan(3);
    for (const c of sticky) expect(motionOk(c), c.join(' > ')).toBe(true);
  });

  it('a rule with a scroll timeline sets the animation with longhands (a minifier folds the timeline into the shorthand, which browsers drop)', () => {
    const rules = css.match(/\{[^{}]*animation-timeline:[^{}]*\}/g) ?? [];
    expect(rules.length).toBeGreaterThanOrEqual(3);
    for (const rule of rules) {
      expect(rule, rule).not.toMatch(/[{;\s]animation:/);
      expect(rule, rule).toMatch(/animation-name:\s*lw-/);
    }
  });

  it('turns on cross-document view transitions, also only when motion is welcome', () => {
    const found = contexts(/navigation:\s*auto/);
    expect(found).toHaveLength(1);
    expect(motionOk(found[0]!)).toBe(true);
  });
});
