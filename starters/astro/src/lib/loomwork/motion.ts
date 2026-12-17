/**
 * Motion sections (spec 059): parallax hero, pinned scroll sequence, exploded view, image-sequence scrubber,
 * counters, horizontal story band, colour switcher and feature spotlight. View models built from a page's
 * `sections` entries, plus the small, pure functions the browser controller (`motion-dom.ts`) uses: scroll progress,
 * frame indices, preload order, counter formatting and the colour → variant mapping.
 *
 * Framework-neutral and identical in the Next.js and Astro starters. Markup is in `motion-html.ts`.
 */
import type { Img, Link, RenderContext } from './content';
import { formatMoney, productPath } from './commerce';
import { findItem, isImageUrl, itemFields, itemSeo, type SiteIndex } from './site-index';
import { toLocalPath } from './paths';

export const MOTION_SECTIONS = [
  'parallax_hero',
  'pinned_sequence',
  'exploded_view',
  'image_sequence',
  'counters',
  'story_band',
  'colour_switcher',
  'feature_spotlight',
] as const;
export type MotionType = (typeof MOTION_SECTIONS)[number];
export const isMotionSection = (type: string): type is MotionType => (MOTION_SECTIONS as readonly string[]).includes(type);

export type HeroLayer = { image: Img; role: 'background' | 'midground' | 'foreground' | 'subject'; depth: number; colourSwap: boolean };
export type PinnedStep = { title: string; text: string | null; image: Img | null };
export type ExplodedLayer = { image: Img; label: string; note: string | null; dx: number; dy: number; ax: number; ay: number };
export type Counter = { value: number; decimals: number; prefix: string; suffix: string; label: string; note: string | null; text: string };
export type StoryMoment = { id: string; year: string | null; title: string; text: string | null; image: Img | null };
export type Colourway = {
  slug: string;
  name: string;
  swatch: string;
  summary: string | null;
  finish: string | null;
  image: Img | null;
  heroImage: Img | null;
  sku: string | null;
  link: Link;
  price: string | null;
};
export type SpotlightCard = { title: string; href: string | null; tagline: string | null; summary: string | null; image: Img | null; stat: string | null; statLabel: string | null };

export type MotionSectionView =
  | { type: 'parallax_hero'; level: 1 | 2; eyebrow: string | null; heading: string; text: string | null; primary: Link | null; secondary: Link | null; layers: HeroLayer[] }
  | { type: 'pinned_sequence'; heading: string | null; intro: string | null; steps: PinnedStep[] }
  | { type: 'exploded_view'; heading: string | null; intro: string | null; width: number; height: number; layers: ExplodedLayer[] }
  | { type: 'image_sequence'; heading: string | null; intro: string | null; frames: string[]; alt: string; width: number | null; height: number | null; length: 'short' | 'medium' | 'long'; caption: string | null }
  | { type: 'counters'; heading: string | null; intro: string | null; items: Counter[] }
  | { type: 'story_band'; heading: string | null; intro: string | null; moments: StoryMoment[] }
  | { type: 'colour_switcher'; id: string; heading: string | null; intro: string | null; legend: string; colourways: Colourway[] }
  | { type: 'feature_spotlight'; heading: string | null; intro: string | null; cards: SpotlightCard[] };

/** What a motion view needs from content.ts (passed in, so the two modules don't import each other). */
export interface MotionHelpers {
  img(ctx: RenderContext, src: string, alt: unknown): Img;
  link(ctx: RenderContext, url: unknown, label: unknown): Link | null;
  href(ctx: RenderContext, raw: string): string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]);
const rows = (v: unknown) => list(v).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x));
const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));

/** A referenced collection item's fields (numeric id, or an item the API already expanded). */
function refItem(index: SiteIndex, ref: unknown): Record<string, unknown> | null {
  if (typeof ref === 'number') {
    const found = findItem(index, ref);
    return found ? (itemFields(found.item) as Record<string, unknown>) : null;
  }
  if (ref && typeof ref === 'object') return itemFields(ref as Record<string, unknown>) as Record<string, unknown>;
  return null;
}
function refItemPath(index: SiteIndex, ref: unknown): string | null {
  const item = typeof ref === 'number' ? findItem(index, ref)?.item : ref && typeof ref === 'object' ? ref : null;
  return item ? toLocalPath(itemSeo(item as Record<string, unknown>)?.url ?? null, index.baseUrl) : null;
}

// --- pure helpers (browser and server) ----------------------------------------------------------------

/**
 * Progress (0 to 1) of a scroll track: 0 when its top reaches the top of the viewport (below `offset`, a sticky
 * header), 1 when its bottom reaches the bottom. A track no taller than the viewport is 0 above and 1 below.
 */
export function trackProgress(top: number, height: number, viewport: number, offset = 0): number {
  const travel = height - (viewport - offset);
  if (travel <= 0) return top - offset <= 0 ? 1 : 0;
  return clamp((offset - top) / travel);
}

/** Progress (0 to 1) of an element through the viewport: 0 as its top enters at the bottom, 1 as its bottom leaves. */
export function viewProgress(top: number, height: number, viewport: number): number {
  return clamp((viewport - top) / (viewport + height));
}

/** The frame to show for a progress, for `count` frames (0 → first, 1 → last). */
export function frameIndex(progress: number, count: number): number {
  if (count <= 1 || !Number.isFinite(progress)) return 0;
  return Math.round(clamp(progress) * (count - 1));
}

/**
 * Scroll scrubbing yields to the slider: once the visitor operates it (keyboard or pointer), scroll stops driving the
 * image sequence until they scroll on through the track by `release` of its length, or the section leaves the
 * viewport (`release()`). Small scrolls, such as the browser bringing the focused slider into view, don't take it back.
 */
export function scrubLock(distance = 0.15) {
  let at: number | null = null;
  let focused = false;
  return {
    /** The slider has keyboard focus: scroll never sets the frame (focusing it may scroll the page smoothly). */
    focus() {
      focused = true;
    },
    blur() {
      focused = false;
    },
    /** The visitor took the slider at this track progress. */
    hold(progress: number) {
      at = Number.isFinite(progress) ? progress : 0;
    },
    release() {
      at = null;
    },
    /** May scroll set the frame at this progress? */
    scrolls(progress: number): boolean {
      if (focused) return false;
      if (at === null) return true;
      if (Math.abs(progress - at) < distance) return false;
      at = null;
      return true;
    },
  };
}

/**
 * The order to preload `count` frames in: coarse to fine (every 8th, then every 4th, every 2nd, the rest), so a
 * scrubber shows a recognisable sequence after a fraction of the downloads and fills in the rest.
 */
export function preloadOrder(count: number): number[] {
  const seen = new Set<number>();
  const order: number[] = [];
  for (let step = 8; step >= 1; step /= 2) {
    for (let i = 0; i < count; i += step) if (!seen.has(i)) (seen.add(i), order.push(i));
  }
  if (count > 0 && !seen.has(count - 1)) order.push(count - 1);
  return order;
}

/** The closest loaded frame to `index` (ties go to the earlier frame), or -1 when nothing is loaded yet. */
export function nearestLoaded(index: number, loaded: ReadonlySet<number> | readonly boolean[], count: number): number {
  const has = (i: number) => (Array.isArray(loaded) ? !!loaded[i] : (loaded as ReadonlySet<number>).has(i));
  index = Math.min(Math.max(0, Math.round(index)), count - 1);
  for (let d = 0; d < count; d++) {
    if (index - d >= 0 && has(index - d)) return index - d;
    if (index + d < count && has(index + d)) return index + d;
  }
  return -1;
}

/** Ease-out cubic, for counters. */
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;

/** A counter's text at progress `t` (0 to 1): the value scaled by the easing, with fixed decimals and grouping. */
export function formatCounter(value: number, opts: { decimals?: number; prefix?: string; suffix?: string; locale?: string } = {}, t = 1): string {
  const decimals = Math.max(0, Math.min(3, Math.floor(opts.decimals ?? 0)));
  const n = value * easeOut(t);
  const text = new Intl.NumberFormat(opts.locale ?? 'en', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(n);
  return `${opts.prefix ?? ''}${text}${opts.suffix ? ` ${opts.suffix}` : ''}`;
}

/** Parallax shift of a layer, in px, after scrolling `scrolled` px: far layers (low depth) lag behind the page. */
export function parallaxShift(scrolled: number, depth: number, strength = 0.5): number {
  return Math.round(Math.max(0, scrolled) * (1 - clamp(depth)) * strength * 10) / 10;
}

type Variant = { sku?: unknown; options?: unknown; price?: unknown; currency?: unknown; stock?: unknown };

/**
 * The variants of a product that have option `optionName` = `value` (case-insensitive), in catalog order.
 * The colour switcher deep-links to the first one (`/shop/<slug>?sku=<sku>`), so the product page opens on it.
 */
export function variantsForOption(variants: unknown, optionName: string, value: string): Array<{ sku: string; price: number; currency: string }> {
  const want = value.trim().toLowerCase();
  const name = optionName.trim().toLowerCase();
  return rows(variants)
    .map((v) => v as Variant)
    .filter((v) =>
      rows(v.options).some((o) => String(o.name ?? '').trim().toLowerCase() === name && String(o.value ?? '').trim().toLowerCase() === want)
    )
    .filter((v) => typeof v.sku === 'string')
    .map((v) => ({ sku: v.sku as string, price: num(v.price), currency: str(v.currency) ?? 'USD' }));
}

/** The colour switcher's link for a colourway: the product page opened on that colour's first variant. */
export function colourLink(productSlug: string, sku: string | null, label: string): Link {
  const base = productPath(productSlug);
  return { href: sku ? `${base}?sku=${encodeURIComponent(sku)}` : base, label };
}

const safeColour = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v.trim()) ? v.trim() : '#888888');
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';

// --- views -----------------------------------------------------------------------------------------------

/** The view for a motion section, or null when `section.type` isn't one. */
export function motionSectionView(ctx: RenderContext, section: { type: string; fields: Record<string, unknown> }, h: MotionHelpers, position = 0): MotionSectionView | null {
  const f = section.fields ?? {};
  const image = (src: unknown, alt: unknown) => (isImageUrl(src) ? h.img(ctx, src, alt) : null);
  switch (section.type) {
    case 'parallax_hero': {
      const roles = ['background', 'midground', 'foreground', 'subject'] as const;
      const layers = rows(f.layers)
        .map((l) => {
          const img = image(l.image, str(l.image_alt) ?? '');
          if (!img) return null;
          const role = roles.find((r) => r === l.role) ?? 'midground';
          return { image: img, role, depth: clamp(num(l.depth, role === 'subject' ? 0.9 : 0.4)), colourSwap: l.colour_swap === true };
        })
        .filter((l): l is HeroLayer => !!l);
      return {
        type: 'parallax_hero',
        level: position === 0 ? 1 : 2,
        eyebrow: str(f.eyebrow),
        heading: str(f.heading) ?? '',
        text: str(f.text),
        primary: h.link(ctx, f.cta_url, f.cta_label),
        secondary: h.link(ctx, f.secondary_cta_url, f.secondary_cta_label),
        layers,
      };
    }
    case 'pinned_sequence':
      return {
        type: 'pinned_sequence',
        heading: str(f.heading),
        intro: str(f.intro),
        steps: rows(f.steps)
          .filter((s) => str(s.title))
          .map((s) => ({ title: String(s.title), text: str(s.text), image: image(s.image, str(s.image_alt) ?? '') })),
      };
    case 'exploded_view':
      return {
        type: 'exploded_view',
        heading: str(f.heading),
        intro: str(f.intro),
        width: num(f.canvas_width, 1400) || 1400,
        height: num(f.canvas_height, 960) || 960,
        layers: rows(f.layers)
          .map((l) => {
            const img = image(l.image, '');
            if (!img) return null;
            return { image: img, label: str(l.label) ?? '', note: str(l.note), dx: num(l.offset_x), dy: num(l.offset_y), ax: num(l.anchor_x, 50), ay: num(l.anchor_y, 50) };
          })
          .filter((l): l is ExplodedLayer => !!l),
      };
    case 'image_sequence': {
      const frames = list(f.frames).filter(isImageUrl);
      const dims = frames.length ? ctx.index.media[frames[0]!] : undefined;
      const length = f.scroll_length === 'short' || f.scroll_length === 'long' ? f.scroll_length : 'medium';
      return {
        type: 'image_sequence',
        heading: str(f.heading),
        intro: str(f.intro),
        frames,
        alt: str(f.frames_alt) ?? str(f.heading) ?? '',
        width: dims?.width ?? null,
        height: dims?.height ?? null,
        length,
        caption: str(f.caption),
      };
    }
    case 'counters':
      return {
        type: 'counters',
        heading: str(f.heading),
        intro: str(f.intro),
        items: rows(f.items)
          .filter((i) => typeof i.value === 'number' && str(i.label))
          .map((i) => {
            const opts = { decimals: num(i.decimals), prefix: str(i.prefix) ?? '', suffix: str(i.suffix) ?? '', locale: ctx.locale };
            return { value: i.value as number, decimals: opts.decimals, prefix: opts.prefix, suffix: opts.suffix, label: String(i.label), note: str(i.note), text: formatCounter(i.value as number, opts) };
          }),
      };
    case 'story_band':
      return {
        type: 'story_band',
        heading: str(f.heading),
        intro: str(f.intro),
        moments: list(f.moments)
          .map((ref) => refItem(ctx.index, ref))
          .filter((m): m is Record<string, unknown> => !!m && !!str(m.title))
          .map((m) => ({ id: str(m.slug) ?? slugify(String(m.title)), year: str(m.year), title: String(m.title), text: str(m.text), image: image(m.image, m.image_alt) })),
      };
    case 'colour_switcher': {
      const product = refItem(ctx.index, f.product);
      const productSlug = str(product?.slug);
      const optionName = str(f.option_name) ?? 'Colour';
      const label = str(f.cta_label) ?? 'Choose this colour';
      const colourways = list(f.colourways)
        .map((ref) => refItem(ctx.index, ref))
        .filter((c): c is Record<string, unknown> => !!c && !!str(c.name))
        .map((c) => {
          const name = String(c.name);
          const matches = product ? variantsForOption(product.variants, optionName, str(c.option_value) ?? name) : [];
          const first = matches[0] ?? null;
          const min = matches.length ? matches.reduce((a, b) => (b.price < a.price ? b : a)) : null;
          return {
            slug: str(c.slug) ?? slugify(name),
            name,
            swatch: safeColour(c.swatch),
            summary: str(c.summary),
            finish: str(c.finish),
            image: image(c.image, c.image_alt),
            heroImage: image(c.hero_image, c.hero_image_alt),
            sku: first?.sku ?? null,
            link: productSlug ? colourLink(productSlug, first?.sku ?? null, `${label.replace(/\s+in this colour$/i, '')} in ${name}`) : { href: '#', label },
            price: min ? formatMoney(min.price, min.currency, ctx.locale) : null,
          };
        });
      return {
        type: 'colour_switcher',
        id: `colours-${productSlug ?? 'product'}-${position}`,
        heading: str(f.heading),
        intro: str(f.intro),
        legend: optionName,
        colourways,
      };
    }
    case 'feature_spotlight':
      return {
        type: 'feature_spotlight',
        heading: str(f.heading),
        intro: str(f.intro),
        cards: list(f.features)
          .map((ref) => ({ fields: refItem(ctx.index, ref), path: refItemPath(ctx.index, ref) }))
          .filter((x): x is { fields: Record<string, unknown>; path: string | null } => !!x.fields && !!str(x.fields.name ?? x.fields.title))
          .map(({ fields: c, path }) => ({
            title: String(c.name ?? c.title),
            href: path && !path.includes('#') ? h.href(ctx, path) : null,
            tagline: str(c.tagline),
            summary: str(c.summary),
            image: image(c.image, c.image_alt),
            stat: str(c.stat_value),
            statLabel: str(c.stat_label),
          })),
      };
    default:
      return null;
  }
}

/** Does a page open with a parallax hero (which then replaces the page's own hero and carries the h1)? */
export const leadsWithMotionHero = (sections: ReadonlyArray<{ type: string; level?: number }>) =>
  sections[0]?.type === 'parallax_hero' && sections[0].level === 1;
