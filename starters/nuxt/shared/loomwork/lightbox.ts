/// <reference lib="dom" />
/**
 * Image lightbox: click an image to see it larger, zoom in and browse its group. Framework-neutral, no
 * dependencies, identical in all four JavaScript starters and the website.
 *
 * Progressive enhancement:
 * - The server wraps an eligible image in `<a href="<largest source>" data-lightbox>` (`lightboxAttrs`,
 *   `lightboxLink`, `wrapHtmlImages`), so without JavaScript the link opens the full image.
 * - In the browser, `mountLightbox()` (once per page load; it survives client-side navigation because it listens
 *   on the document) turns those links into a modal `<dialog>` viewer.
 *
 * Markup contract:
 * - `<a href data-lightbox>`: always opens in the lightbox. `data-lightbox="auto"` (what the helpers emit) only
 *   when the full image is meaningfully larger than it is shown; otherwise the link is switched off.
 * - `data-no-lightbox` on an image, a link or any ancestor opts out.
 * - Galleries (`gallery: true`, or the images inside a `.gallery`, `.gallery-grid` or `[data-lightbox-group]`
 *   container, never a `.logo-grid`): every image is enlargeable whatever its alt text, unless it is tiny, so
 *   visitors can step through the whole gallery; `galleryCaption` gives each one a caption.
 * - `img[data-lightbox]` outside a link, and the images inside a `[data-lightbox-scope]` container, are wrapped in
 *   the browser (for Markdown or other HTML the server doesn't wrap).
 * - Groups (Previous/Next, "3 of 8"): the links with the same `data-lightbox-group="name"`; otherwise the links
 *   inside the closest `[data-lightbox-group]` container, else the closest `article`, else `main`, else the page.
 * - Caption: the enclosing figure's figcaption, else `data-lightbox-caption`, else the alt text;
 *   `data-lightbox-credit` adds a credit line.
 *
 * The `reference lib="dom"` line lets server-side type projects without the DOM lib (Nuxt's server) import the
 * markup helpers; the browser part only ever runs in the browser.
 */

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers (shared by the server markup and the browser controller)
// ---------------------------------------------------------------------------------------------------------------

/** The shape of an image view in every starter (`Img`). */
export interface LightboxImage {
  src: string;
  alt: string;
  width?: number;
  height?: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface SrcsetCandidate {
  url: string;
  /** Width descriptor (`640w`). */
  w: number | null;
  /** Density descriptor (`2x`); a candidate without a descriptor is 1x. */
  x: number | null;
}

/** Parse a `srcset` attribute (URLs may contain commas; descriptors are optional). */
export function parseSrcset(srcset: string | null | undefined): SrcsetCandidate[] {
  const out: SrcsetCandidate[] = [];
  const s = srcset ?? '';
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /[\s,]/.test(s[i]!)) i++;
    if (i >= s.length) break;
    let j = i;
    while (j < s.length && !/\s/.test(s[j]!)) j++;
    let url = s.slice(i, j);
    i = j;
    let descriptor = '';
    if (url.endsWith(',')) url = url.replace(/,+$/, '');
    else {
      while (i < s.length && s[i] !== ',') descriptor += s[i++];
    }
    if (!url) continue;
    const d = descriptor.trim();
    const w = /^(\d+)w$/i.exec(d);
    const x = /^(\d*\.?\d+)x$/i.exec(d);
    out.push({ url, w: w ? Number(w[1]) : null, x: x ? Number(x[1]) : d ? null : 1 });
  }
  return out;
}

/** The biggest candidate of a srcset: by width descriptor, else by density. Null for an empty srcset. */
export function largestCandidate(srcset: string | null | undefined): SrcsetCandidate | null {
  let best: SrcsetCandidate | null = null;
  for (const c of parseSrcset(srcset)) {
    if (!best) best = c;
    else if (c.w !== null && (best.w === null || c.w > best.w)) best = c;
    else if (c.w === null && best.w === null && (c.x ?? 1) > (best.x ?? 1)) best = c;
  }
  return best;
}

/** The largest available source of an image: the link's href, else the srcset's biggest candidate, else src. */
export function largestSource(img: { src?: string | null; srcset?: string | null; href?: string | null }): string {
  if (img.href) return img.href;
  return largestCandidate(img.srcset)?.url ?? img.src ?? '';
}

/** Is an image file a vector (zooms to any size)? */
export const isVector = (url: string) => /\.svg(?:[?#]|$)/i.test(url);

/** Below this known width an image is not worth enlarging (icons, logos, thumbnails of thumbnails). */
export const MIN_LIGHTBOX_WIDTH = 240;
/** "Meaningfully larger": the full image must be at least this many times the size it is shown at. */
export const MIN_GAIN = 1.25;

/**
 * Server-side rule: may this image get a lightbox link? It needs alt text (decorative `alt=""` images don't) and,
 * when its width is known, at least `MIN_LIGHTBOX_WIDTH` pixels. `always` skips both checks; `gallery` (an image in
 * a gallery) skips the alt text check only.
 */
export function lightboxable(image: LightboxImage | null | undefined, opts: { always?: boolean; gallery?: boolean } = {}): image is LightboxImage {
  if (!image?.src) return false;
  if (opts.always) return true;
  if (!opts.gallery && !image.alt?.trim()) return false;
  return !(image.width && image.width < MIN_LIGHTBOX_WIDTH && !isVector(image.src));
}

export interface EligibilityInput {
  /** `data-lightbox` value: `'always'` for any value but `auto`, `'auto'`, or null when not marked. */
  marked: 'always' | 'auto' | null;
  /** `data-no-lightbox` on the image, its link or an ancestor. */
  optedOut: boolean;
  alt: string;
  /** Inside a link that goes somewhere else. */
  inForeignLink: boolean;
  /** `role="presentation"`/`none` or `aria-hidden`. */
  decorative?: boolean;
  /** Inside a gallery container: enlargeable without alt text. */
  gallery?: boolean;
  /** How big it is shown (CSS pixels); zero when not laid out yet. */
  rendered: Size;
  /** The best known size of the largest source; null when unknown. */
  largest: Size | null;
  vector?: boolean;
}

/** Browser-side rule: should this image open in the lightbox? */
export function isEligible(i: EligibilityInput): boolean {
  if (i.optedOut || i.inForeignLink) return false;
  if (i.marked === 'always') return true;
  if ((!i.alt.trim() && !i.gallery) || i.decorative) return false;
  if (i.vector) return true;
  if (!i.largest || !i.largest.width || !i.rendered.width) return true; // unknown yet: decide again once loaded
  return i.largest.width >= i.rendered.width * MIN_GAIN || (!!i.rendered.height && i.largest.height >= i.rendered.height * MIN_GAIN);
}

export interface LightboxLinkOptions {
  /** Name a group shared by links in different containers. */
  group?: string | null;
  caption?: string | null;
  credit?: string | null;
  /** Open in the lightbox whatever its size (diagrams, screenshots). Default: `auto`. */
  always?: boolean;
  /** The largest source when it isn't `image.src`. */
  href?: string | null;
  /**
   * One image of a gallery: enlargeable without alt text (still not when tiny) and always opens, so the whole
   * gallery can be browsed. Pass a `caption` (`galleryCaption`) so it never shows up empty.
   */
  gallery?: boolean;
}

/**
 * Caption of the `index`th of `count` gallery images: its alt text (or caption), else "<title> — photo 2 of 5",
 * else "Photo 2 of 5". Never empty.
 */
export function galleryCaption(alt: string | null | undefined, title: string | null | undefined, index: number, count: number): string {
  const own = alt?.trim();
  if (own) return own;
  const name = title?.trim();
  const position = count > 1 ? `photo ${index + 1} of ${count}` : 'photo';
  return name ? `${name} — ${position}` : position[0]!.toUpperCase() + position.slice(1);
}

/** Attributes of the link that wraps an image (spread them onto an `<a>`; React, Vue, Svelte and Astro all accept them). */
export function lightboxAttrs(image: LightboxImage, opts: LightboxLinkOptions = {}): Record<string, string> {
  const a: Record<string, string> = {
    href: opts.href || image.src,
    'data-lightbox': opts.always || opts.gallery ? '' : 'auto',
    'aria-label': image.alt?.trim() || (opts.gallery && opts.caption?.trim()) ? `Enlarge image: ${image.alt?.trim() || opts.caption!.trim()}` : 'Enlarge image',
  };
  if (image.width && image.height) {
    a['data-lightbox-width'] = String(image.width);
    a['data-lightbox-height'] = String(image.height);
  }
  if (opts.group) a['data-lightbox-group'] = opts.group;
  if (opts.caption) a['data-lightbox-caption'] = opts.caption;
  if (opts.credit) a['data-lightbox-credit'] = opts.credit;
  return a;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);

/** `lightboxAttrs` as an opening `<a …>` tag for HTML-string renderers; close it with `</a>`. */
export function lightboxLinkOpen(image: LightboxImage, opts: LightboxLinkOptions = {}): string {
  const attrs = Object.entries(lightboxAttrs(image, opts))
    .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${esc(v)}"`))
    .join('');
  return `<a class="lw-lightbox-link"${attrs}>`;
}

/** Wrap `imgHtml` in a lightbox link when the image is eligible (`lightboxable`); otherwise return it unchanged. */
export function lightboxLink(image: LightboxImage | null | undefined, imgHtml: string, opts: LightboxLinkOptions = {}): string {
  return lightboxable(image, opts) ? `${lightboxLinkOpen(image, opts)}${imgHtml}</a>` : imgHtml;
}

const TAG = /<a\b[^>]*>|<\/a\s*>|<img\b[^>]*>/gi;
const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/** The attributes of one start tag (values as written, still entity-encoded). */
function tagAttrs(tag: string): Map<string, string> {
  const m = new Map<string, string>();
  const body = tag.replace(/^<\w+/, '').replace(/\/?>$/, '');
  for (const a of body.matchAll(ATTR)) m.set(a[1]!.toLowerCase(), a[2] ?? a[3] ?? a[4] ?? '');
  return m;
}

const decodeQuotes = (v: string) => v.replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');

/**
 * Rich text: wrap every eligible `<img>` that isn't already inside a link in a lightbox link to its largest
 * source. Images without alt text, with `data-no-lightbox` or `role="presentation"` stay as they are;
 * `data-lightbox` on an image forces it.
 */
export function wrapHtmlImages(html: string, opts: Pick<LightboxLinkOptions, 'group'> = {}): string {
  if (!html || !/<img\b/i.test(html)) return html;
  let depth = 0;
  return html.replace(TAG, (tag) => {
    if (/^<a\b/i.test(tag)) {
      depth++;
      return tag;
    }
    if (/^<\/a/i.test(tag)) {
      depth = Math.max(0, depth - 1);
      return tag;
    }
    if (depth > 0) return tag;
    const a = tagAttrs(tag);
    const src = a.get('src');
    if (!src || a.has('data-no-lightbox') || /^(presentation|none)$/i.test(a.get('role') ?? '') || a.get('aria-hidden') === 'true') return tag;
    const marked = a.get('data-lightbox');
    const always = marked !== undefined && marked !== 'auto';
    const alt = decodeQuotes(a.get('alt') ?? '');
    const width = Number(a.get('width')) || undefined;
    const height = Number(a.get('height')) || undefined;
    const href = decodeQuotes(largestSource({ src, srcset: a.get('srcset') }));
    const sized = !a.has('srcset');
    const image: LightboxImage = { src: href, alt, width: sized ? width : undefined, height: sized ? height : undefined };
    if (!lightboxable(image, { always })) return tag;
    return `${lightboxLinkOpen(image, { always, group: opts.group })}${tag}</a>`;
  });
}

/** "3 of 8" (visible) and "Image 3 of 8" (announced). */
export const counterText = (index: number, count: number) => `${index + 1} of ${count}`;
export const announceText = (index: number, count: number, caption: string) =>
  `${count > 1 ? `Image ${index + 1} of ${count}` : 'Image'}${caption ? `: ${caption}` : ''}`;

/** Next index in a group of `count`, wrapping at both ends. */
export function step(index: number, count: number, by: 1 | -1): number {
  if (count <= 0) return 0;
  return (((index + by) % count) + count) % count;
}

export type LightboxAction = 'close' | 'prev' | 'next' | 'first' | 'last' | 'zoom' | 'pan-left' | 'pan-right' | 'pan-up' | 'pan-down';

/** What a key does: arrows browse the group, or pan while zoomed; Esc closes; Z, +, - zoom. */
export function keyAction(key: string, s: { zoomed: boolean; count: number }): LightboxAction | null {
  switch (key) {
    case 'Escape':
    case 'Esc':
      return 'close';
    case 'ArrowLeft':
    case 'Left':
      return s.zoomed ? 'pan-left' : s.count > 1 ? 'prev' : null;
    case 'ArrowRight':
    case 'Right':
      return s.zoomed ? 'pan-right' : s.count > 1 ? 'next' : null;
    case 'ArrowUp':
    case 'Up':
      return s.zoomed ? 'pan-up' : null;
    case 'ArrowDown':
    case 'Down':
      return s.zoomed ? 'pan-down' : null;
    case 'Home':
      return !s.zoomed && s.count > 1 ? 'first' : null;
    case 'End':
      return !s.zoomed && s.count > 1 ? 'last' : null;
    case 'z':
    case 'Z':
      return 'zoom';
    case '+':
    case '=':
      return s.zoomed ? null : 'zoom';
    case '-':
    case '_':
      return s.zoomed ? 'zoom' : null;
    default:
      return null;
  }
}

/** Zoom factor: 2×, or the image's natural size when that is smaller; vectors always 2×. 1 means "can't zoom". */
export function zoomScale(natural: Size | null, fitted: Size, vector = false): number {
  if (!fitted.width || !fitted.height) return 1;
  if (vector) return 2;
  if (!natural?.width) return 1;
  const r = Math.min(natural.width / fitted.width, natural.height ? natural.height / fitted.height : Infinity);
  const s = Math.min(2, r);
  return s < 1.1 ? 1 : Math.round(s * 1000) / 1000;
}

/** Keep a zoomed image covering the viewport: it can't be dragged past its edges (or off centre when smaller). */
export function clampPan(pan: Point, fitted: Size, scale: number, viewport: Size): Point {
  const maxX = Math.max(0, (fitted.width * scale - viewport.width) / 2);
  const maxY = Math.max(0, (fitted.height * scale - viewport.height) / 2);
  const c = (v: number, m: number) => (m === 0 ? 0 : Math.min(m, Math.max(-m, v)));
  return { x: c(pan.x, maxX), y: c(pan.y, maxY) };
}

/**
 * Zoom in at a point (relative to the image's centre, unscaled), keeping that point under the pointer. The image is
 * centred and scaled about its centre, so the offset is `-point × (scale − 1)`, clamped.
 */
export function zoomAt(point: Point, fitted: Size, scale: number, viewport: Size): Point {
  return clampPan({ x: -point.x * (scale - 1), y: -point.y * (scale - 1) }, fitted, scale, viewport);
}

/** How far the arrow keys pan a zoomed image, in CSS pixels. */
export const PAN_STEP = 80;

export function panBy(action: LightboxAction, pan: Point): Point {
  switch (action) {
    case 'pan-left':
      return { x: pan.x + PAN_STEP, y: pan.y };
    case 'pan-right':
      return { x: pan.x - PAN_STEP, y: pan.y };
    case 'pan-up':
      return { x: pan.x, y: pan.y + PAN_STEP };
    case 'pan-down':
      return { x: pan.x, y: pan.y - PAN_STEP };
    default:
      return pan;
  }
}

/** A horizontal swipe browses the group (left → next); ignored while zoomed (dragging pans instead). */
export function swipeAction(dx: number, dy: number, zoomed: boolean): 'prev' | 'next' | null {
  if (zoomed || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 'next' : 'prev';
}

/** Two taps within 300 ms and 30 px make a double tap. */
export function isDoubleTap(prev: { t: number; x: number; y: number } | null, next: { t: number; x: number; y: number }): boolean {
  return !!prev && next.t - prev.t < 300 && Math.hypot(next.x - prev.x, next.y - prev.y) < 30;
}

// ---------------------------------------------------------------------------------------------------------------
// Controller: the viewer's state and behaviour, over a small view interface (the DOM one is below; tests use a fake)
// ---------------------------------------------------------------------------------------------------------------

export interface LightboxItem {
  /** Largest source. */
  href: string;
  /** What is already loaded (the thumbnail), shown until the large image arrives. */
  thumb: string;
  alt: string;
  caption: string;
  credit: string;
  /** Known size of the largest source. */
  size: Size | null;
  /** Gets focus back when the viewer closes. */
  trigger: { focus(options?: { preventScroll?: boolean }): void } | null;
}

export interface LightboxView {
  show(): void;
  hide(): void;
  /** Show an item; `loaded(natural)` is called by the view once the large image has loaded. */
  render(item: LightboxItem, index: number, count: number): void;
  /** Apply a transform (scale 1 and no pan = fitted). */
  transform(scale: number, pan: Point): void;
  announce(text: string): void;
  /** Sizes at the moment: the fitted image (unscaled) and the stage. */
  measure(): { fitted: Size; viewport: Size };
  setZoomable(zoomable: boolean, zoomed: boolean): void;
}

export interface LightboxController {
  open(items: LightboxItem[], index: number): void;
  close(): void;
  /** Called by the view when the view itself closed (Esc on a native dialog). */
  closed(): void;
  go(index: number): void;
  act(action: LightboxAction, at?: Point): void;
  /** Handle a key; true when it did something. */
  key(key: string): boolean;
  /** Natural size of the current large image, once loaded. */
  loaded(natural: Size): void;
  /** Drag by a delta while zoomed. */
  drag(dx: number, dy: number): void;
  readonly state: { open: boolean; index: number; count: number; scale: number; zoomed: boolean; pan: Point; zoomable: boolean };
}

export function createLightboxController(view: LightboxView): LightboxController {
  let items: LightboxItem[] = [];
  let index = 0;
  let open = false;
  let zoomed = false;
  let scale = 1;
  let pan: Point = { x: 0, y: 0 };
  let natural: Size | null = null;

  const current = () => items[index];
  const maxScale = () => {
    const item = current();
    if (!item) return 1;
    const { fitted } = view.measure();
    return zoomScale(natural ?? item.size, fitted, isVector(item.href));
  };
  const apply = () => {
    view.transform(zoomed ? scale : 1, zoomed ? pan : { x: 0, y: 0 });
    view.setZoomable(maxScale() > 1, zoomed);
  };
  const unzoom = () => {
    zoomed = false;
    scale = 1;
    pan = { x: 0, y: 0 };
  };
  const show = () => {
    const item = current();
    if (!item) return;
    unzoom();
    natural = item.size;
    view.render(item, index, items.length);
    view.announce(announceText(index, items.length, item.caption || item.alt));
    apply();
  };

  const c: LightboxController = {
    open(list, at) {
      if (!list.length) return;
      items = list;
      index = Math.min(Math.max(0, at), list.length - 1);
      if (!open) view.show();
      open = true;
      show();
    },
    close() {
      if (!open) return;
      view.hide();
      c.closed();
    },
    closed() {
      if (!open) return;
      open = false;
      unzoom();
      const trigger = current()?.trigger;
      trigger?.focus({ preventScroll: true });
    },
    go(i) {
      if (!open || !items.length) return;
      index = ((i % items.length) + items.length) % items.length;
      show();
    },
    act(action, at) {
      if (!open) return;
      switch (action) {
        case 'close':
          return c.close();
        case 'prev':
          return c.go(step(index, items.length, -1));
        case 'next':
          return c.go(step(index, items.length, 1));
        case 'first':
          return c.go(0);
        case 'last':
          return c.go(items.length - 1);
        case 'zoom': {
          if (zoomed) unzoom();
          else {
            const s = maxScale();
            if (s <= 1) return;
            const { fitted, viewport } = view.measure();
            zoomed = true;
            scale = s;
            pan = zoomAt(at ?? { x: 0, y: 0 }, fitted, s, viewport);
          }
          return apply();
        }
        default: {
          if (!zoomed) return;
          const { fitted, viewport } = view.measure();
          pan = clampPan(panBy(action, pan), fitted, scale, viewport);
          return apply();
        }
      }
    },
    key(k) {
      const a = keyAction(k, { zoomed, count: items.length });
      if (!open || !a) return false;
      c.act(a);
      return true;
    },
    loaded(n) {
      natural = n;
      apply();
    },
    drag(dx, dy) {
      if (!open || !zoomed) return;
      const { fitted, viewport } = view.measure();
      pan = clampPan({ x: pan.x + dx, y: pan.y + dy }, fitted, scale, viewport);
      apply();
    },
    get state() {
      return { open, index, count: items.length, scale: zoomed ? scale : 1, zoomed, pan, zoomable: open && maxScale() > 1 };
    },
  };
  return c;
}

// ---------------------------------------------------------------------------------------------------------------
// Browser: the DOM view, the scan that switches links on and off, and the document listeners
// ---------------------------------------------------------------------------------------------------------------

export interface LightboxLabels {
  dialog: string;
  close: string;
  previous: string;
  next: string;
  zoomIn: string;
  zoomOut: string;
  loading: string;
  enlarge: string;
}

export const LIGHTBOX_LABELS: LightboxLabels = {
  dialog: 'Image viewer',
  close: 'Close',
  previous: 'Previous image',
  next: 'Next image',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  loading: 'Loading the full image',
  enlarge: 'Enlarge image',
};

const TRIGGER = 'a[data-lightbox]';
const OPT_OUT = '[data-no-lightbox]';
/** Containers whose images are a gallery (enlargeable without alt text); a logo grid never is. */
const GALLERY = '.gallery, .gallery-grid, [data-lightbox-group]';
const inGallery = (el: Element) => !!el.closest(GALLERY) && !el.closest('.logo-grid');
const ICONS = {
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  zoom: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h6M11 8v6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = (paths: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function markedAs(el: Element): EligibilityInput['marked'] {
  const v = el.getAttribute('data-lightbox');
  return v === null ? null : v === 'auto' ? 'auto' : 'always';
}

function numAttr(el: Element, name: string): number {
  return Number(el.getAttribute(name)) || 0;
}

/** Known size of a trigger's largest source: its data attributes, else the loaded image when it is that source. */
function largestSize(link: Element, img: HTMLImageElement | null): Size | null {
  const w = numAttr(link, 'data-lightbox-width');
  const h = numAttr(link, 'data-lightbox-height');
  if (w && h) return { width: w, height: h };
  if (!img || !img.complete || !img.naturalWidth) return null;
  const href = (link as HTMLAnchorElement).href || link.getAttribute('data-lightbox-href') || '';
  const shown = img.currentSrc || img.src;
  if (href && shown && href !== shown && !img.srcset) return null; // the link goes to a different (presumably bigger) file
  const big = largestCandidate(img.srcset);
  if (big?.w) return { width: big.w, height: Math.round((big.w * img.naturalHeight) / img.naturalWidth) };
  return { width: img.naturalWidth, height: img.naturalHeight };
}

/** Wrap an image in a lightbox link in the browser (for HTML the server didn't wrap). */
function wrapImage(img: HTMLImageElement, marked: 'always' | 'auto'): HTMLAnchorElement {
  const a = img.ownerDocument.createElement('a');
  a.href = largestSource({ src: img.currentSrc || img.src, srcset: img.srcset });
  a.className = 'lw-lightbox-link';
  a.setAttribute('data-lightbox', marked === 'always' ? '' : 'auto');
  a.setAttribute('aria-label', img.alt.trim() ? `${LIGHTBOX_LABELS.enlarge}: ${img.alt.trim()}` : LIGHTBOX_LABELS.enlarge);
  const w = numAttr(img, 'data-lightbox-width');
  const h = numAttr(img, 'data-lightbox-height');
  if (w && h) {
    a.setAttribute('data-lightbox-width', String(w));
    a.setAttribute('data-lightbox-height', String(h));
  }
  img.replaceWith(a);
  a.append(img);
  return a;
}

/** Switch a link on or off (an `auto` link to an image that isn't bigger than shown is not worth a click). */
function setActive(link: HTMLAnchorElement, on: boolean) {
  const off = link.hasAttribute('data-lightbox-off');
  if (on && off) {
    link.setAttribute('href', link.getAttribute('data-lightbox-href') ?? '');
    const label = link.getAttribute('data-lightbox-label');
    if (label) link.setAttribute('aria-label', label);
    link.removeAttribute('data-lightbox-off');
  } else if (!on && !off) {
    link.setAttribute('data-lightbox-href', link.getAttribute('href') ?? '');
    const label = link.getAttribute('aria-label');
    if (label) link.setAttribute('data-lightbox-label', label);
    link.removeAttribute('href');
    link.removeAttribute('aria-label');
    link.setAttribute('data-lightbox-off', '');
  }
}

function evaluate(link: HTMLAnchorElement) {
  const img = link.querySelector('img');
  const r = img?.getBoundingClientRect();
  const ok = isEligible({
    marked: markedAs(link),
    optedOut: !!link.closest(OPT_OUT) || !!img?.hasAttribute('data-no-lightbox'),
    alt: img?.alt ?? link.getAttribute('aria-label') ?? '',
    inForeignLink: false,
    gallery: inGallery(link),
    decorative: !!img && (/^(presentation|none)$/i.test(img.getAttribute('role') ?? '') || img.getAttribute('aria-hidden') === 'true'),
    rendered: { width: r?.width ?? 0, height: r?.height ?? 0 },
    largest: largestSize(link, img),
    vector: isVector(link.getAttribute('href') ?? link.getAttribute('data-lightbox-href') ?? ''),
  });
  setActive(link, ok);
}

/** Wrap marked or scoped images and switch `auto` links on or off. Safe to call again (after navigation, resize). */
export function scanLightbox(scope?: ParentNode): void {
  if (typeof document === 'undefined') return;
  const root = scope ?? document;
  const scoped = Array.from(root.querySelectorAll<HTMLImageElement>('img[data-lightbox], [data-lightbox-scope] img'));
  if (root instanceof Element && root.matches('[data-lightbox-scope]')) scoped.push(...Array.from(root.querySelectorAll('img')));
  for (const img of scoped) {
    if (img.closest('a, button, [role="button"]') || img.closest(OPT_OUT)) continue;
    const marked = markedAs(img) ?? 'auto';
    if (marked === 'auto' && ((!img.alt.trim() && !inGallery(img)) || /^(presentation|none)$/i.test(img.getAttribute('role') ?? ''))) continue;
    wrapImage(img, marked);
  }
  for (const link of Array.from(root.querySelectorAll<HTMLAnchorElement>(TRIGGER))) evaluate(link);
}

/** The links that browse together with `link`, in document order. */
export function groupFor(link: Element): HTMLAnchorElement[] {
  const doc = link.ownerDocument;
  const named = link.getAttribute('data-lightbox-group');
  const active = (l: HTMLAnchorElement) => !l.hasAttribute('data-lightbox-off') && !!l.getAttribute('href') && !l.closest(OPT_OUT);
  if (named) return Array.from(doc.querySelectorAll<HTMLAnchorElement>(TRIGGER)).filter((l) => l.getAttribute('data-lightbox-group') === named && active(l));
  const container = link.closest('[data-lightbox-group]') ?? link.closest('article') ?? link.closest('main') ?? doc.body;
  return Array.from(container.querySelectorAll<HTMLAnchorElement>(TRIGGER)).filter(
    (l) => !l.getAttribute('data-lightbox-group') && active(l) && (l.closest('[data-lightbox-group]') ?? container) === (link.closest('[data-lightbox-group]') ?? container)
  );
}

/**
 * The links to browse when `link` is clicked, and where to start. A group can list its images as `hidden` links (a
 * product gallery shows one image at a time): a visible link to the same image then opens at its hidden twin.
 */
export function openList(link: HTMLAnchorElement): { links: HTMLAnchorElement[]; index: number } {
  const group = groupFor(link);
  if (!group.includes(link)) return { links: [link], index: 0 };
  const twin = group.find((l) => l !== link && l.hidden && l.getAttribute('href') === link.getAttribute('href'));
  if (!twin) return { links: group, index: group.indexOf(link) };
  const links = group.filter((l) => l !== link);
  return { links, index: links.indexOf(twin) };
}

/** Caption for a link: the figcaption of its own figure, `data-lightbox-caption`, or alt text; in a gallery never empty. */
export function captionFor(link: Element): { caption: string; credit: string; alt: string } {
  const img = link.querySelector('img');
  const alt = img?.alt.trim() ?? '';
  const figure = link.closest('figure');
  // a figure's caption describes its image; a figure around a whole gallery doesn't describe each one
  const own = figure && figure.querySelectorAll(TRIGGER).length === 1;
  const figcaption = own ? (figure.querySelector('figcaption')?.textContent?.replace(/\s+/g, ' ').trim() ?? '') : '';
  let caption = figcaption || link.getAttribute('data-lightbox-caption') || alt;
  if (!caption && inGallery(link)) {
    // a gallery image without alt text or caption: "Photo 2 of 5"
    const group = groupFor(link);
    caption = galleryCaption('', null, Math.max(0, group.indexOf(link as HTMLAnchorElement)), group.length);
  }
  const credit = link.getAttribute('data-lightbox-credit') ?? figure?.querySelector('[data-credit]')?.textContent?.trim() ?? '';
  return { caption, credit, alt };
}

function itemFor(link: HTMLAnchorElement): LightboxItem {
  const img = link.querySelector('img');
  const w = numAttr(link, 'data-lightbox-width');
  const h = numAttr(link, 'data-lightbox-height');
  return {
    href: link.href,
    thumb: img ? img.currentSrc || img.src : link.href,
    ...captionFor(link),
    size: w && h ? { width: w, height: h } : null,
    trigger: link,
  };
}

/** The DOM view: one native modal `<dialog>`, built on first use. */
function domView(doc: Document, labels: LightboxLabels, onLoad: (n: Size) => void, onClosed: () => void) {
  const dialog = doc.createElement('dialog');
  dialog.className = 'lw-lightbox';
  dialog.setAttribute('aria-label', labels.dialog);
  dialog.innerHTML =
    `<div class="lw-lightbox__stage"><img class="lw-lightbox__img" alt="" draggable="false">` +
    `<span class="lw-lightbox__spinner" role="status" hidden><span class="lw-lightbox__sr">${esc(labels.loading)}</span></span></div>` +
    `<div class="lw-lightbox__bar"><p class="lw-lightbox__caption"><span class="lw-lightbox__text"></span><small class="lw-lightbox__credit"></small></p>` +
    `<span class="lw-lightbox__count" aria-hidden="true"></span>` +
    `<button type="button" class="lw-lightbox__button" data-lightbox-action="prev" aria-label="${esc(labels.previous)}">${icon(ICONS.prev)}</button>` +
    `<button type="button" class="lw-lightbox__button" data-lightbox-action="next" aria-label="${esc(labels.next)}">${icon(ICONS.next)}</button>` +
    `<button type="button" class="lw-lightbox__button" data-lightbox-action="zoom" aria-pressed="false" aria-label="${esc(labels.zoomIn)}">${icon(ICONS.zoom)}</button>` +
    `<button type="button" class="lw-lightbox__button lw-lightbox__close" data-lightbox-action="close" aria-label="${esc(labels.close)}" autofocus>${icon(ICONS.close)}</button></div>` +
    `<p class="lw-lightbox__sr" aria-live="polite"></p>`;
  doc.body.append(dialog);
  const q = <T extends Element>(s: string) => dialog.querySelector(s) as T;
  const stage = q<HTMLElement>('.lw-lightbox__stage');
  const image = q<HTMLImageElement>('.lw-lightbox__img');
  const spinner = q<HTMLElement>('.lw-lightbox__spinner');
  const text = q<HTMLElement>('.lw-lightbox__text');
  const credit = q<HTMLElement>('.lw-lightbox__credit');
  const count = q<HTMLElement>('.lw-lightbox__count');
  const live = q<HTMLElement>('p.lw-lightbox__sr');
  const btn = (a: string) => q<HTMLButtonElement>(`[data-lightbox-action="${a}"]`);
  let token = 0;
  let previousOverflow = '';
  dialog.addEventListener('close', () => {
    doc.documentElement.style.overflow = previousOverflow;
    image.removeAttribute('src');
    onClosed();
  });

  const view: LightboxView = {
    show() {
      previousOverflow = doc.documentElement.style.overflow;
      doc.documentElement.style.overflow = 'hidden';
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      btn('close').focus({ preventScroll: true });
    },
    hide() {
      if (dialog.open) dialog.close();
    },
    render(item, index, n) {
      const mine = ++token;
      image.alt = item.alt;
      image.src = item.thumb;
      image.classList.toggle('lw-lightbox__img--vector', isVector(item.href));
      text.textContent = item.caption;
      credit.textContent = item.credit;
      credit.hidden = !item.credit;
      count.textContent = n > 1 ? counterText(index, n) : '';
      btn('prev').hidden = btn('next').hidden = n < 2;
      if (item.href === item.thumb && image.complete && image.naturalWidth) {
        spinner.hidden = true;
        onLoad({ width: image.naturalWidth, height: image.naturalHeight });
        return;
      }
      spinner.hidden = false;
      const full = new Image();
      full.decoding = 'async';
      full.onload = () => {
        if (mine !== token) return;
        image.src = item.href;
        spinner.hidden = true;
        onLoad({ width: full.naturalWidth, height: full.naturalHeight });
      };
      full.onerror = () => {
        if (mine === token) spinner.hidden = true;
      };
      full.src = item.href;
    },
    transform(s, pan) {
      image.style.transform = s === 1 && !pan.x && !pan.y ? '' : `translate(${pan.x}px, ${pan.y}px) scale(${s})`;
      dialog.toggleAttribute('data-zoomed', s > 1);
    },
    announce(t) {
      live.textContent = t;
    },
    measure() {
      // layout sizes, which transforms (and their transitions) don't change
      return { fitted: { width: image.offsetWidth, height: image.offsetHeight }, viewport: { width: stage.clientWidth, height: stage.clientHeight } };
    },
    setZoomable(zoomable, zoomed) {
      const z = btn('zoom');
      z.hidden = !zoomable;
      z.setAttribute('aria-pressed', String(zoomed));
      z.setAttribute('aria-label', zoomed ? labels.zoomOut : labels.zoomIn);
    },
  };
  return { dialog, stage, image, view };
}

export interface MountOptions {
  labels?: Partial<LightboxLabels>;
}

type Mounted = { refs: number; cleanup: () => void; scan: () => void };
const GLOBAL = '__loomworkLightbox';

/**
 * Start the lightbox on this page: one dialog, listeners on the document (so links added later, by client-side
 * navigation, work too). Calling it again only re-scans; the returned function stops it when every caller has.
 */
export function mountLightbox(options: MountOptions = {}): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};
  const w = window as unknown as Record<string, Mounted | undefined>;
  const existing = w[GLOBAL];
  if (existing) {
    existing.refs++;
    existing.scan();
    return release(w);
  }
  const doc = document;
  const labels = { ...LIGHTBOX_LABELS, ...options.labels };
  let built: ReturnType<typeof domView> | null = null;
  let controller: LightboxController | null = null;
  const ensure = () => {
    if (!built) {
      built = domView(doc, labels, (n) => controller?.loaded(n), () => controller?.closed());
      controller = createLightboxController(built.view);
      wire(built, controller);
    }
    return { built, controller: controller! };
  };

  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element | null)?.closest?.(TRIGGER) as HTMLAnchorElement | null;
    if (!link || !link.getAttribute('href') || link.hasAttribute('data-lightbox-off') || link.closest(OPT_OUT)) return;
    if (markedAs(link) === 'auto') evaluate(link);
    if (link.hasAttribute('data-lightbox-off')) return e.preventDefault();
    e.preventDefault();
    const { links, index } = openList(link);
    const items = links.map(itemFor);
    items[index]!.trigger = link;
    ensure().controller.open(items, index);
  };
  // Images load after the scan: check `auto` links again once their image has a natural size.
  const onLoad = (e: Event) => {
    const t = e.target as Element | null;
    if (t instanceof HTMLImageElement && !t.closest('.lw-lightbox')) {
      const link = t.closest(TRIGGER) as HTMLAnchorElement | null;
      if (link) evaluate(link);
      else if (t.matches('img[data-lightbox], [data-lightbox-scope] img')) scanLightbox(t.parentElement ?? doc);
    }
  };
  let resizeTimer = 0;
  const onResize = () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => scanLightbox(doc), 200);
  };
  doc.addEventListener('click', onClick);
  doc.addEventListener('load', onLoad, true);
  window.addEventListener('resize', onResize, { passive: true });
  scanLightbox(doc);

  const state: Mounted = {
    refs: 1,
    scan: () => scanLightbox(doc),
    cleanup: () => {
      doc.removeEventListener('click', onClick);
      doc.removeEventListener('load', onLoad, true);
      window.removeEventListener('resize', onResize);
      clearTimeout(resizeTimer);
      if (built) {
        controller?.close();
        built.dialog.remove();
      }
      w[GLOBAL] = undefined;
    },
  };
  w[GLOBAL] = state;
  return release(w);
}

function release(w: Record<string, Mounted | undefined>): () => void {
  let done = false;
  return () => {
    const m = w[GLOBAL];
    if (done || !m) return;
    done = true;
    if (--m.refs <= 0) m.cleanup();
  };
}

/** Pointer, keyboard and button wiring for the DOM view. */
function wire(b: ReturnType<typeof domView>, c: LightboxController) {
  const { dialog, stage, image } = b;
  const centreOffset = (e: { clientX: number; clientY: number }): Point => {
    const r = image.getBoundingClientRect();
    const s = c.state.scale || 1;
    return { x: (e.clientX - (r.left + r.width / 2)) / s, y: (e.clientY - (r.top + r.height / 2)) / s };
  };
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Esc') return; // the dialog's own cancel → close
    const target = e.target as Element;
    if (target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
    if (c.key(e.key)) e.preventDefault();
  });
  dialog.addEventListener('click', (e) => {
    const t = e.target as Element;
    const action = t.closest('[data-lightbox-action]')?.getAttribute('data-lightbox-action') as LightboxAction | null;
    if (action) return c.act(action);
    // the backdrop and the empty stage close; the image and the bar don't
    if (!moved && downOnBackdrop && (t === dialog || t === stage)) c.close();
  });
  dialog.addEventListener('dblclick', (e) => {
    // touch double taps are handled on pointerup (some browsers also send dblclick for them)
    if (e.target === image && lastType !== 'touch') c.act('zoom', centreOffset(e));
  });

  let start: { x: number; y: number; id: number; type: string } | null = null;
  let last: Point | null = null;
  let moved = false;
  let downOnBackdrop = false;
  let lastTap: { t: number; x: number; y: number } | null = null;
  let lastType = '';
  dialog.addEventListener('pointerdown', (e) => {
    downOnBackdrop = e.target === dialog || e.target === stage;
  });
  stage.addEventListener('pointerdown', (e) => {
    lastType = e.pointerType;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType };
    last = { x: e.clientX, y: e.clientY };
    moved = false;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id || !last) return;
    if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
      moved = true;
      // keep dragging when the pointer leaves the image
      if (c.state.zoomed) stage.setPointerCapture?.(e.pointerId);
    }
    if (c.state.zoomed) {
      dialog.setAttribute('data-dragging', '');
      c.drag(e.clientX - last.x, e.clientY - last.y);
      e.preventDefault();
    }
    last = { x: e.clientX, y: e.clientY };
  });
  const end = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const s = start;
    start = null;
    dialog.removeAttribute('data-dragging');
    if (e.type === 'pointercancel') return;
    const swipe = s.type === 'mouse' ? null : swipeAction(e.clientX - s.x, e.clientY - s.y, c.state.zoomed);
    if (swipe) {
      lastTap = null;
      return c.act(swipe);
    }
    if (s.type === 'touch' && !moved && e.target === image) {
      const tap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
      if (isDoubleTap(lastTap, tap)) {
        lastTap = null;
        c.act('zoom', centreOffset(e));
      } else lastTap = tap;
    }
    // let the click that follows a drag not close the viewer
    if (moved) setTimeout(() => (moved = false), 0);
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  if (reducedMotion()) dialog.setAttribute('data-reduced-motion', '');
}
