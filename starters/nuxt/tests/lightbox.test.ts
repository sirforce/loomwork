/**
 * Image lightbox (shared core `lightbox.ts`): eligibility, the markup that wraps images, largest-source selection,
 * keyboard and swipe handling, zoom maths and the controller (grouping, focus return) over a fake view.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  announceText,
  clampPan,
  counterText,
  createLightboxController,
  isDoubleTap,
  galleryCaption,
  isEligible,
  keyAction,
  largestCandidate,
  largestSource,
  lightboxable,
  lightboxAttrs,
  lightboxLink,
  mountLightbox,
  parseSrcset,
  scanLightbox,
  step,
  swipeAction,
  wrapHtmlImages,
  zoomAt,
  zoomScale,
  type EligibilityInput,
  type LightboxItem,
  type LightboxView,
} from '../shared/loomwork/lightbox';

describe('sources', () => {
  it('parses srcset candidates, including URLs with commas and no descriptor', () => {
    expect(parseSrcset('/a.jpg 640w, /b.jpg 1280w')).toEqual([
      { url: '/a.jpg', w: 640, x: null },
      { url: '/b.jpg', w: 1280, x: null },
    ]);
    expect(parseSrcset('https://cdn.test/c_fill,w_400/x.jpg 1x, https://cdn.test/c_fill,w_800/x.jpg 2x')).toEqual([
      { url: 'https://cdn.test/c_fill,w_400/x.jpg', w: null, x: 1 },
      { url: 'https://cdn.test/c_fill,w_800/x.jpg', w: null, x: 2 },
    ]);
    expect(parseSrcset('/only.jpg')).toEqual([{ url: '/only.jpg', w: null, x: 1 }]);
    expect(parseSrcset('')).toEqual([]);
    expect(parseSrcset(null)).toEqual([]);
  });

  it('picks the largest candidate by width, else by density', () => {
    expect(largestCandidate('/s.jpg 320w, /l.jpg 1600w, /m.jpg 960w')?.url).toBe('/l.jpg');
    expect(largestCandidate('/a.jpg, /b.jpg 3x, /c.jpg 2x')?.url).toBe('/b.jpg');
    expect(largestCandidate('/_next/image?url=%2Fx.jpg&w=640&q=75 640w, /_next/image?url=%2Fx.jpg&w=3840&q=75 3840w')?.url).toBe(
      '/_next/image?url=%2Fx.jpg&w=3840&q=75'
    );
    expect(largestCandidate('')).toBeNull();
  });

  it('prefers the link href, then the srcset, then src', () => {
    expect(largestSource({ src: '/s.jpg', srcset: '/l.jpg 2000w', href: '/original.jpg' })).toBe('/original.jpg');
    expect(largestSource({ src: '/s.jpg', srcset: '/m.jpg 800w, /l.jpg 2000w' })).toBe('/l.jpg');
    expect(largestSource({ src: '/s.jpg' })).toBe('/s.jpg');
  });
});

describe('eligibility', () => {
  const base: EligibilityInput = {
    marked: 'auto',
    optedOut: false,
    alt: 'A harbour at dusk',
    inForeignLink: false,
    rendered: { width: 400, height: 300 },
    largest: { width: 1600, height: 1200 },
  };

  it('server side: needs alt text and a worthwhile width unless forced', () => {
    expect(lightboxable({ src: '/a.jpg', alt: 'Harbour', width: 1600, height: 900 })).toBe(true);
    expect(lightboxable({ src: '/a.jpg', alt: 'Harbour' })).toBe(true);
    expect(lightboxable({ src: '/a.jpg', alt: '', width: 1600 })).toBe(false);
    expect(lightboxable({ src: '/a.jpg', alt: '  ' })).toBe(false);
    expect(lightboxable({ src: '/logo.png', alt: 'Logo', width: 120, height: 40 })).toBe(false);
    expect(lightboxable({ src: '/icon.svg', alt: 'Diagram', width: 120, height: 40 })).toBe(true);
    expect(lightboxable({ src: '/a.jpg', alt: '' }, { always: true })).toBe(true);
    expect(lightboxable(null)).toBe(false);
  });

  it('browser side: bigger than shown, with alt text, not opted out, not in another link', () => {
    expect(isEligible(base)).toBe(true);
    expect(isEligible({ ...base, optedOut: true })).toBe(false);
    expect(isEligible({ ...base, marked: 'always', optedOut: true })).toBe(false);
    expect(isEligible({ ...base, inForeignLink: true })).toBe(false);
    expect(isEligible({ ...base, alt: '' })).toBe(false);
    expect(isEligible({ ...base, decorative: true })).toBe(false);
    // not meaningfully larger than shown
    expect(isEligible({ ...base, largest: { width: 450, height: 338 } })).toBe(false);
    expect(isEligible({ ...base, largest: { width: 500, height: 375 } })).toBe(true);
    // unless explicitly marked, or a vector
    expect(isEligible({ ...base, marked: 'always', alt: '', largest: { width: 400, height: 300 } })).toBe(true);
    expect(isEligible({ ...base, vector: true, largest: { width: 400, height: 300 } })).toBe(true);
    // unknown yet: allowed until the image loads
    expect(isEligible({ ...base, largest: null })).toBe(true);
    expect(isEligible({ ...base, rendered: { width: 0, height: 0 } })).toBe(true);
  });
});

describe('galleries', () => {
  it('an image in a gallery is enlargeable without alt text, unless tiny', () => {
    expect(lightboxable({ src: '/a.jpg', alt: '' }, { gallery: true })).toBe(true);
    expect(lightboxable({ src: '/a.jpg', alt: '', width: 1600, height: 900 }, { gallery: true })).toBe(true);
    expect(lightboxable({ src: '/logo.png', alt: '', width: 120, height: 40 }, { gallery: true })).toBe(false);
    expect(lightboxable({ src: '', alt: '' }, { gallery: true })).toBe(false);
  });

  it('always opens (browses the whole gallery), labelled and captioned from the caption when there is no alt', () => {
    expect(lightboxAttrs({ src: '/a.jpg', alt: '' }, { gallery: true, caption: 'Dolomites — photo 2 of 5' })).toEqual({
      href: '/a.jpg',
      'data-lightbox': '',
      'aria-label': 'Enlarge image: Dolomites — photo 2 of 5',
      'data-lightbox-caption': 'Dolomites — photo 2 of 5',
    });
    expect(lightboxAttrs({ src: '/a.jpg', alt: 'Tre Cime at sunrise' }, { gallery: true, caption: 'Tre Cime at sunrise' })['aria-label']).toBe(
      'Enlarge image: Tre Cime at sunrise'
    );
    expect(lightboxLink({ src: '/a.jpg', alt: '' }, '<img src="/a.jpg" alt="">', { gallery: true, caption: 'Photo 1 of 2' })).toBe(
      '<a class="lw-lightbox-link" href="/a.jpg" data-lightbox aria-label="Enlarge image: Photo 1 of 2" data-lightbox-caption="Photo 1 of 2"><img src="/a.jpg" alt=""></a>'
    );
  });

  it('captions: the alt text, else "<title> — photo 2 of 5", never empty', () => {
    expect(galleryCaption('  Tre Cime at sunrise ', 'Dolomites', 0, 5)).toBe('Tre Cime at sunrise');
    expect(galleryCaption('', 'Dolomites', 1, 5)).toBe('Dolomites — photo 2 of 5');
    expect(galleryCaption(null, null, 2, 3)).toBe('Photo 3 of 3');
    expect(galleryCaption('', '  ', 0, 1)).toBe('Photo');
    expect(galleryCaption(undefined, 'Dolomites', 0, 1)).toBe('Dolomites — photo');
  });

  it('browser side: a gallery image needs no alt text, but still not opted out, decorative-by-role or in another link', () => {
    const g: EligibilityInput = { marked: 'auto', optedOut: false, alt: '', inForeignLink: false, rendered: { width: 300, height: 200 }, largest: { width: 1600, height: 1000 }, gallery: true };
    expect(isEligible(g)).toBe(true);
    expect(isEligible({ ...g, gallery: false })).toBe(false);
    expect(isEligible({ ...g, optedOut: true })).toBe(false);
    expect(isEligible({ ...g, inForeignLink: true })).toBe(false);
    expect(isEligible({ ...g, decorative: true })).toBe(false);
  });
});

describe('markup', () => {
  const image = { src: 'https://media.test/harbour.jpg', alt: 'Harbour "at" dusk', width: 2400, height: 1600 };

  it('builds the link attributes: largest source, label, size, group, caption', () => {
    expect(lightboxAttrs(image, { group: 'gallery', caption: 'Dusk', credit: 'Photo: A. Lee' })).toEqual({
      href: 'https://media.test/harbour.jpg',
      'data-lightbox': 'auto',
      'aria-label': 'Enlarge image: Harbour "at" dusk',
      'data-lightbox-width': '2400',
      'data-lightbox-height': '1600',
      'data-lightbox-group': 'gallery',
      'data-lightbox-caption': 'Dusk',
      'data-lightbox-credit': 'Photo: A. Lee',
    });
    expect(lightboxAttrs({ src: '/d.svg', alt: 'Diagram' }, { always: true, href: '/d-large.svg' })).toEqual({
      href: '/d-large.svg',
      'data-lightbox': '',
      'aria-label': 'Enlarge image: Diagram',
    });
  });

  it('wraps image HTML in an escaped link, or leaves ineligible images alone', () => {
    const html = lightboxLink(image, '<img src="x">');
    expect(html).toBe(
      '<a class="lw-lightbox-link" href="https://media.test/harbour.jpg" data-lightbox="auto" aria-label="Enlarge image: Harbour &quot;at&quot; dusk" data-lightbox-width="2400" data-lightbox-height="1600"><img src="x"></a>'
    );
    expect(lightboxLink({ ...image, alt: '' }, '<img src="x">')).toBe('<img src="x">');
    expect(lightboxLink({ ...image, alt: '' }, '<img src="x">', { always: true })).toContain(' data-lightbox aria-label="Enlarge image"');
  });

  it('wraps rich-text images not already in a link, with their largest source', () => {
    const html =
      '<p>Intro</p><figure><img src="/a-640.jpg" srcset="/a-640.jpg 640w, /a-1600.jpg 1600w" alt="Market"><figcaption>Saturday</figcaption></figure>' +
      '<a href="/elsewhere"><img src="/b.jpg" alt="Linked"></a>' +
      '<img src="/c.jpg" alt="">' +
      '<img src="/d.jpg" alt="Out" data-no-lightbox>' +
      "<img src='/e.jpg' alt='Quote &quot;here&quot;' width='1200' height='800'>" +
      '<img src="/f.png" alt="" data-lightbox>' +
      '<img src="/g.png" alt="Tiny" width="64" height="64">';
    const out = wrapHtmlImages(html, { group: 'body' });
    expect(out).toContain('<a class="lw-lightbox-link" href="/a-1600.jpg" data-lightbox="auto" aria-label="Enlarge image: Market" data-lightbox-group="body"><img src="/a-640.jpg"');
    expect(out).toContain('<a href="/elsewhere"><img src="/b.jpg" alt="Linked"></a>');
    expect(out).toContain('</a><img src="/c.jpg" alt="">');
    expect(out).not.toContain('href="/d.jpg"');
    expect(out).toContain('href="/e.jpg" data-lightbox="auto" aria-label="Enlarge image: Quote &quot;here&quot;" data-lightbox-width="1200" data-lightbox-height="800"');
    expect(out).toContain('<a class="lw-lightbox-link" href="/f.png" data-lightbox aria-label="Enlarge image" data-lightbox-group="body"><img src="/f.png"');
    expect(out).not.toContain('href="/g.png"');
    expect(wrapHtmlImages('<p>No images</p>')).toBe('<p>No images</p>');
    expect(wrapHtmlImages(wrapHtmlImages(html))).toBe(wrapHtmlImages(html));
  });
});

describe('keys, swipes and zoom maths', () => {
  it('maps keys to actions: arrows browse, or pan when zoomed', () => {
    expect(keyAction('Escape', { zoomed: false, count: 3 })).toBe('close');
    expect(keyAction('ArrowLeft', { zoomed: false, count: 3 })).toBe('prev');
    expect(keyAction('ArrowRight', { zoomed: false, count: 3 })).toBe('next');
    expect(keyAction('ArrowRight', { zoomed: false, count: 1 })).toBeNull();
    expect(keyAction('ArrowLeft', { zoomed: true, count: 3 })).toBe('pan-left');
    expect(keyAction('ArrowUp', { zoomed: true, count: 3 })).toBe('pan-up');
    expect(keyAction('ArrowDown', { zoomed: false, count: 3 })).toBeNull();
    expect(keyAction('Home', { zoomed: false, count: 3 })).toBe('first');
    expect(keyAction('End', { zoomed: false, count: 3 })).toBe('last');
    expect(keyAction('z', { zoomed: false, count: 1 })).toBe('zoom');
    expect(keyAction('+', { zoomed: false, count: 1 })).toBe('zoom');
    expect(keyAction('+', { zoomed: true, count: 1 })).toBeNull();
    expect(keyAction('-', { zoomed: true, count: 1 })).toBe('zoom');
    expect(keyAction('a', { zoomed: false, count: 3 })).toBeNull();
  });

  it('wraps around the group', () => {
    expect(step(0, 3, -1)).toBe(2);
    expect(step(2, 3, 1)).toBe(0);
    expect(step(1, 3, 1)).toBe(2);
    expect(step(0, 0, 1)).toBe(0);
  });

  it('counts and announces', () => {
    expect(counterText(2, 8)).toBe('3 of 8');
    expect(announceText(2, 8, 'Market')).toBe('Image 3 of 8: Market');
    expect(announceText(0, 1, 'Diagram')).toBe('Image: Diagram');
  });

  it('zooms to 2×, or the natural size when smaller; vectors always 2×', () => {
    expect(zoomScale({ width: 4000, height: 3000 }, { width: 1000, height: 750 })).toBe(2);
    expect(zoomScale({ width: 1500, height: 1125 }, { width: 1000, height: 750 })).toBe(1.5);
    expect(zoomScale({ width: 1050, height: 788 }, { width: 1000, height: 750 })).toBe(1);
    expect(zoomScale({ width: 800, height: 600 }, { width: 1000, height: 750 })).toBe(1);
    expect(zoomScale(null, { width: 1000, height: 750 })).toBe(1);
    expect(zoomScale(null, { width: 1000, height: 750 }, true)).toBe(2);
    expect(zoomScale({ width: 4000, height: 3000 }, { width: 0, height: 0 })).toBe(1);
  });

  it('keeps the point under the pointer and never pans past the edges', () => {
    const fitted = { width: 1000, height: 600 };
    const viewport = { width: 1200, height: 800 };
    // 2× → 2000 × 1200 in a 1200 × 800 stage: up to 400 px either way horizontally, 200 vertically
    expect(zoomAt({ x: 100, y: 50 }, fitted, 2, viewport)).toEqual({ x: -100, y: -50 });
    expect(zoomAt({ x: 450, y: 280 }, fitted, 2, viewport)).toEqual({ x: -400, y: -200 });
    expect(zoomAt({ x: -450, y: -280 }, fitted, 2, viewport)).toEqual({ x: 400, y: 200 });
    // scaled image still narrower than the stage: stays centred
    expect(clampPan({ x: 300, y: 300 }, { width: 400, height: 300 }, 1.5, viewport)).toEqual({ x: 0, y: 0 });
  });

  it('swipes browse (left → next) unless zoomed or mostly vertical; double taps are quick and close', () => {
    expect(swipeAction(-120, 10, false)).toBe('next');
    expect(swipeAction(120, -10, false)).toBe('prev');
    expect(swipeAction(-30, 0, false)).toBeNull();
    expect(swipeAction(-120, 200, false)).toBeNull();
    expect(swipeAction(-120, 0, true)).toBeNull();
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 200, x: 15, y: 12 })).toBe(true);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 400, x: 15, y: 12 })).toBe(false);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, { t: 100, x: 80, y: 12 })).toBe(false);
    expect(isDoubleTap(null, { t: 100, x: 80, y: 12 })).toBe(false);
  });
});

describe('controller', () => {
  function setup() {
    const calls: string[] = [];
    const view: LightboxView & { transforms: Array<[number, { x: number; y: number }]>; zoomable: boolean } = {
      transforms: [],
      zoomable: false,
      show: () => calls.push('show'),
      hide: () => calls.push('hide'),
      render: (item, i, n) => calls.push(`render ${item.href} ${i}/${n}`),
      transform(s, p) {
        this.transforms.push([s, p]);
      },
      announce: (t) => calls.push(`announce ${t}`),
      measure: () => ({ fitted: { width: 1000, height: 600 }, viewport: { width: 1200, height: 800 } }),
      setZoomable(z) {
        this.zoomable = z;
      },
    };
    const triggers = [0, 1, 2].map(() => ({ focus: vi.fn() }));
    const items: LightboxItem[] = triggers.map((trigger, i) => ({
      href: `/full-${i}.jpg`,
      thumb: `/thumb-${i}.jpg`,
      alt: `Photo ${i}`,
      caption: i === 1 ? 'Caption one' : '',
      credit: '',
      size: { width: 3000, height: 1800 },
      trigger,
    }));
    return { calls, view, triggers, items, c: createLightboxController(view) };
  }

  it('opens at the clicked image, browses with keys and announces the position', () => {
    const { calls, c, items } = setup();
    c.open(items, 1);
    expect(calls.slice(0, 3)).toEqual(['show', 'render /full-1.jpg 1/3', 'announce Image 2 of 3: Caption one']);
    expect(c.key('ArrowRight')).toBe(true);
    expect(c.state.index).toBe(2);
    expect(c.key('ArrowRight')).toBe(true);
    expect(c.state.index).toBe(0);
    expect(c.key('ArrowLeft')).toBe(true);
    expect(c.state.index).toBe(2);
    expect(c.key('Home')).toBe(true);
    expect(c.state.index).toBe(0);
    expect(calls).toContain('announce Image 1 of 3: Photo 0');
    expect(c.key('q')).toBe(false);
  });

  it('returns focus to the trigger of the image on screen when it closes', () => {
    const { c, items, triggers, calls } = setup();
    c.open(items, 0);
    c.act('next');
    c.close();
    expect(calls).toContain('hide');
    expect(triggers[1]!.focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(triggers[0]!.focus).not.toHaveBeenCalled();
    expect(c.state.open).toBe(false);
    // the native dialog's own close (Esc) reports back once
    c.open(items, 2);
    c.closed();
    c.closed();
    expect(triggers[2]!.focus).toHaveBeenCalledTimes(1);
    expect(c.key('ArrowRight')).toBe(false);
  });

  it('zooms at the pointer, pans with arrows and drags inside the edges, and resets on the next image', () => {
    const { c, items, view } = setup();
    c.open(items, 0);
    expect(view.zoomable).toBe(true);
    c.act('zoom', { x: 100, y: 50 });
    expect(c.state).toMatchObject({ zoomed: true, scale: 2, pan: { x: -100, y: -50 } });
    expect(c.key('ArrowLeft')).toBe(true); // pans, doesn't browse
    expect(c.state).toMatchObject({ index: 0, pan: { x: -20, y: -50 } });
    c.drag(-1000, 0);
    expect(c.state.pan).toEqual({ x: -400, y: -50 });
    c.act('zoom');
    expect(c.state).toMatchObject({ zoomed: false, scale: 1 });
    expect(view.transforms.at(-1)).toEqual([1, { x: 0, y: 0 }]);
    c.act('zoom');
    c.act('next');
    expect(c.state).toMatchObject({ index: 1, zoomed: false });
  });

  it("can't zoom an image that isn't bigger than it is shown", () => {
    const { c, items, view } = setup();
    c.open([{ ...items[0]!, size: { width: 1000, height: 600 } }], 0);
    expect(view.zoomable).toBe(false);
    c.act('zoom');
    expect(c.state.zoomed).toBe(false);
    // the large image turns out to be bigger once it loads
    c.loaded({ width: 2000, height: 1200 });
    expect(view.zoomable).toBe(true);
    // a single image doesn't browse
    expect(c.key('ArrowRight')).toBe(false);
  });
});

describe('outside the browser', () => {
  it('does nothing', () => {
    expect(typeof mountLightbox()).toBe('function');
    expect(() => scanLightbox()).not.toThrow();
  });
});

describe('shared with the other starters', () => {
  // lightbox.ts is identical in all four JavaScript starters and the website (like the commerce files).
  const next = resolve(__dirname, '..', '..', 'nextjs', 'src', 'lib', 'loomwork', 'lightbox.ts');
  it.skipIf(!existsSync(next))('matches the Next.js starter’s copy', () => {
    expect(readFileSync(resolve(__dirname, '..', 'shared', 'loomwork', 'lightbox.ts'), 'utf8')).toBe(readFileSync(next, 'utf8'));
  });
});
