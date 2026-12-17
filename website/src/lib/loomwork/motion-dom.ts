/**
 * Browser controller for the motion sections (spec 059). Shared by both starters: Astro runs it from a component
 * script, Next.js from a client component. No dependencies.
 *
 * - CSS scroll-driven animations (`animation-timeline`) do the parallax and the exploded view where the browser
 *   supports them; elsewhere this file drives the same CSS custom properties from one passive scroll listener and a
 *   single requestAnimationFrame per frame, only for sections that are on screen (IntersectionObserver).
 * - `prefers-reduced-motion: reduce` gets static layouts: no pinning, no scrubbing, no counting, no parallax. The
 *   colour switcher and the sequence's "Turn" slider still work, because they only move when asked to.
 * - Nothing here is needed to read the content: without JavaScript every section is plain, readable HTML.
 */
import { formatCounter, frameIndex, nearestLoaded, preloadOrder, scrubLock, trackProgress } from './motion';

type Cleanup = () => void;
type Updater = (viewport: number) => void;

export interface MotionOptions {
  /** Overrides for tests. */
  reducedMotion?: boolean;
  scrollTimelines?: boolean;
}

const mq = (q: string) => typeof matchMedia === 'function' && matchMedia(q).matches;
const WIDE = '(min-width: 900px)';
/** Height of the sticky site header, where pinned stages stick. */
const stickyTop = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lw-sticky-top')) || 72;

/** Run every on-screen section's updater once per animation frame while the page scrolls. */
function scroller() {
  const active = new Set<Updater>();
  let frame = 0;
  const run = () => {
    frame = 0;
    const vh = window.innerHeight;
    for (const u of active) u(vh);
  };
  const request = () => {
    if (!frame && active.size) frame = requestAnimationFrame(run);
  };
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request, { passive: true });
  return {
    watch(el: Element, update: Updater, margin = '25% 0px'): Cleanup {
      const io = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            if (e.isIntersecting) active.add(update);
            else active.delete(update);
          }
          request();
        },
        { rootMargin: margin }
      );
      io.observe(el);
      return () => {
        io.disconnect();
        active.delete(update);
      };
    },
    request,
    stop() {
      removeEventListener('scroll', request);
      removeEventListener('resize', request);
      if (frame) cancelAnimationFrame(frame);
      active.clear();
    },
  };
}

function parallax(el: HTMLElement, s: ReturnType<typeof scroller>, o: Required<MotionOptions>): Cleanup {
  const cleanups: Cleanup[] = [];
  // Colour switcher → swap the hero's subject render (works with reduced motion too)
  const onColour = (e: Event) => {
    const d = (e as CustomEvent<{ hero?: string; heroAlt?: string }>).detail;
    if (!d?.hero) return;
    el.querySelectorAll<HTMLImageElement>('[data-lw-colour-swap]').forEach((img) => {
      img.removeAttribute('srcset');
      img.src = d.hero!;
      if (d.heroAlt) img.alt = d.heroAlt;
    });
  };
  document.addEventListener('lw:colour', onColour);
  cleanups.push(() => document.removeEventListener('lw:colour', onColour));
  if (!o.reducedMotion && !o.scrollTimelines) {
    el.classList.add('is-js-scroll');
    cleanups.push(s.watch(el, () => el.style.setProperty('--lw-scrolled', `${Math.max(0, -el.getBoundingClientRect().top)}px`)));
  }
  return () => cleanups.forEach((c) => c());
}

function pinned(el: HTMLElement): Cleanup {
  const steps = [...el.querySelectorAll<HTMLElement>('.lw-pinned__step')];
  const imgs = [...el.querySelectorAll<HTMLElement>('.lw-pinned__img')];
  const setActive = (i: number) => {
    steps.forEach((st, j) => st.classList.toggle('is-active', i === j));
    imgs.forEach((img) => img.classList.toggle('is-active', img.dataset.step === String(i)));
  };
  let io: IntersectionObserver | null = null;
  const apply = () => {
    const on = mq(WIDE);
    el.classList.toggle('is-enhanced', on);
    io?.disconnect();
    io = null;
    if (!on) return;
    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
      },
      { rootMargin: '-45% 0px -45% 0px' }
    );
    steps.forEach((st) => io!.observe(st));
  };
  apply();
  const media = matchMedia(WIDE);
  media.addEventListener?.('change', apply);
  return () => {
    io?.disconnect();
    media.removeEventListener?.('change', apply);
  };
}

function exploded(el: HTMLElement, s: ReturnType<typeof scroller>, o: Required<MotionOptions>): Cleanup {
  if (o.reducedMotion || o.scrollTimelines) return () => {};
  el.classList.add('is-js-scroll');
  const track = el.querySelector<HTMLElement>('.lw-exploded__track')!;
  const stage = el.querySelector<HTMLElement>('.lw-exploded__stage')!;
  return s.watch(track, (vh) => {
    const r = track.getBoundingClientRect();
    stage.style.setProperty('--p', trackProgress(r.top, r.height, vh, stickyTop()).toFixed(3));
  });
}

function sequence(el: HTMLElement, s: ReturnType<typeof scroller>, o: Required<MotionOptions>): Cleanup {
  const frames = JSON.parse(el.querySelector('[data-lw-frames]')?.textContent ?? '[]') as string[];
  const canvas = el.querySelector<HTMLCanvasElement>('.lw-sequence__canvas');
  const ctx = canvas?.getContext('2d');
  const slider = el.querySelector<HTMLInputElement>('[data-lw-frame]');
  const controls = el.querySelector<HTMLElement>('.lw-sequence__controls');
  if (!frames.length || !canvas || !ctx) return () => {};
  const images: Array<HTMLImageElement | undefined> = [];
  const loaded: boolean[] = [];
  let want = 0;
  let shown = -1;
  const draw = () => {
    const i = nearestLoaded(want, loaded, frames.length);
    if (i < 0 || i === shown) return;
    const img = images[i]!;
    if (!canvas.width) {
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    shown = i;
    el.classList.add('has-canvas');
  };
  const show = (i: number) => {
    want = i;
    if (slider && slider.value !== String(i)) slider.value = String(i);
    draw();
  };
  // Preload coarse to fine once the section comes near (frames are small; the first decode shows a full turn)
  let started = false;
  const preload = () => {
    if (started) return;
    started = true;
    for (const i of preloadOrder(frames.length)) {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        loaded[i] = true;
        draw();
      };
      img.src = frames[i]!;
      images[i] = img;
    }
  };
  const near = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (preload(), near.disconnect()), { rootMargin: '150% 0px' });
  near.observe(el);
  const cleanups: Cleanup[] = [() => near.disconnect()];
  const track = el.querySelector<HTMLElement>('.lw-sequence__track');
  const progress = () => {
    if (!track) return 0;
    const r = track.getBoundingClientRect();
    return trackProgress(r.top, r.height, window.innerHeight, stickyTop());
  };
  // The slider wins over scroll scrubbing until the visitor scrolls on or the section leaves the viewport
  const lock = scrubLock();
  if (controls && slider) {
    controls.hidden = false;
    const onInput = () => show(Number(slider.value));
    const take = () => lock.hold(progress());
    const onKey = (e: KeyboardEvent) => e.key !== 'Tab' && (take(), lock.focus());
    slider.addEventListener('input', onInput);
    slider.addEventListener('input', take);
    slider.addEventListener('pointerdown', take);
    slider.addEventListener('keydown', onKey);
    // Keyboard focus (not a pointer press, which the distance rule handles) holds the frame until blur
    const onFocus = () => slider.matches(':focus-visible') && lock.focus();
    const onBlur = () => lock.blur();
    slider.addEventListener('focus', onFocus);
    slider.addEventListener('blur', onBlur);
    cleanups.push(() => {
      slider.removeEventListener('focus', onFocus);
      slider.removeEventListener('blur', onBlur);
    });
    cleanups.push(() => {
      slider.removeEventListener('input', onInput);
      slider.removeEventListener('input', take);
      slider.removeEventListener('pointerdown', take);
      slider.removeEventListener('keydown', onKey);
    });
  }
  if (!o.reducedMotion && track) {
    el.classList.add('is-enhanced');
    const away = new IntersectionObserver((e) => e.some((x) => !x.isIntersecting) && lock.release());
    away.observe(el);
    cleanups.push(
      () => away.disconnect(),
      s.watch(track, (vh) => {
        const r = track.getBoundingClientRect();
        const p = trackProgress(r.top, r.height, vh, stickyTop());
        if (lock.scrolls(p)) show(frameIndex(p, frames.length));
      })
    );
  }
  return () => cleanups.forEach((c) => c());
}

function counters(el: HTMLElement, o: Required<MotionOptions>): Cleanup {
  if (o.reducedMotion) return () => {};
  const values = [...el.querySelectorAll<HTMLElement>('.lw-counter__value')];
  const fmt = (v: HTMLElement, t: number) =>
    formatCounter(Number(v.dataset.value), { decimals: Number(v.dataset.decimals) || 0, prefix: v.dataset.prefix ?? '', suffix: v.dataset.suffix ?? '', locale: document.documentElement.lang || 'en' }, t);
  // Only count up what the reader hasn't seen yet
  if (el.getBoundingClientRect().top < window.innerHeight) return () => {};
  values.forEach((v) => (v.textContent = fmt(v, 0)));
  let raf = 0;
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / 1400);
        values.forEach((v) => (v.textContent = fmt(v, t)));
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    },
    { threshold: 0.35 }
  );
  io.observe(el);
  return () => {
    io.disconnect();
    cancelAnimationFrame(raf);
    values.forEach((v) => (v.textContent = fmt(v, 1)));
  };
}

function band(el: HTMLElement, s: ReturnType<typeof scroller>, o: Required<MotionOptions>): Cleanup {
  if (o.reducedMotion) return () => {};
  const track = el.querySelector<HTMLElement>('.lw-band__track')!;
  const viewport = el.querySelector<HTMLElement>('.lw-band__viewport')!;
  const list = el.querySelector<HTMLElement>('.lw-band__list')!;
  let shift = 0;
  let stop: Cleanup | null = null;
  const measure = () => {
    const on = mq(WIDE);
    el.classList.toggle('is-enhanced', on);
    stop?.();
    stop = null;
    if (!on) {
      list.style.transform = '';
      track.style.height = '';
      return;
    }
    shift = Math.max(0, list.scrollWidth - viewport.clientWidth);
    track.style.height = `calc(100vh - var(--lw-sticky-top, 72px) + ${shift}px)`;
    stop = s.watch(track, (vh) => {
      const r = track.getBoundingClientRect();
      list.style.transform = `translate3d(${(-trackProgress(r.top, r.height, vh, stickyTop()) * shift).toFixed(1)}px, 0, 0)`;
    });
    s.request();
  };
  // Keyboard: bring a focused moment into view by scrolling the page to its place on the track
  const onFocus = (e: FocusEvent) => {
    if (!el.classList.contains('is-enhanced') || !shift) return;
    const item = (e.target as HTMLElement).closest<HTMLElement>('.lw-band__item');
    if (!item) return;
    const r = track.getBoundingClientRect();
    const travel = r.height - (innerHeight - stickyTop());
    const p = Math.min(1, item.offsetLeft / shift);
    scrollTo({ top: scrollY + r.top - stickyTop() + p * travel, behavior: 'instant' as ScrollBehavior });
  };
  el.addEventListener('focusin', onFocus);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => measure()) : null;
  ro?.observe(viewport);
  measure();
  return () => {
    stop?.();
    ro?.disconnect();
    el.removeEventListener('focusin', onFocus);
  };
}

function colours(el: HTMLElement): Cleanup {
  const link = el.querySelector<HTMLAnchorElement>('[data-lw-colour-link]');
  const summary = el.querySelector<HTMLElement>('[data-lw-colour-summary]');
  const imgs = [...el.querySelectorAll<HTMLImageElement>('.lw-colours__img')];
  const onChange = (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (!input.matches('.lw-colours__input')) return;
    const i = Number(input.dataset.i);
    if (link && input.dataset.href) {
      link.href = input.dataset.href;
      link.textContent = input.dataset.label ?? link.textContent;
    }
    if (summary) summary.textContent = input.dataset.summary ?? input.value;
    imgs.forEach((img) => {
      const on = Number(img.dataset.i) === i;
      img.alt = on ? (img.dataset.alt ?? '') : '';
      if (on) img.removeAttribute('aria-hidden');
      else img.setAttribute('aria-hidden', 'true');
    });
    document.dispatchEvent(new CustomEvent('lw:colour', { detail: { slug: input.value, sku: input.dataset.sku, hero: input.dataset.hero, heroAlt: input.dataset.heroAlt } }));
  };
  el.addEventListener('change', onChange);
  return () => el.removeEventListener('change', onChange);
}

function spotlight(el: HTMLElement, o: Required<MotionOptions>): Cleanup {
  if (o.reducedMotion || !mq('(hover: hover) and (pointer: fine)')) return () => {};
  let raf = 0;
  let last: PointerEvent | null = null;
  const apply = () => {
    raf = 0;
    const card = (last?.target as HTMLElement | null)?.closest<HTMLElement>('.lw-spotlight__card');
    if (!card || !last) return;
    const r = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${(last.clientX - r.left).toFixed(0)}px`);
    card.style.setProperty('--my', `${(last.clientY - r.top).toFixed(0)}px`);
  };
  const onMove = (e: PointerEvent) => {
    last = e;
    if (!raf) raf = requestAnimationFrame(apply);
  };
  el.classList.add('is-tracking');
  el.addEventListener('pointermove', onMove, { passive: true });
  return () => {
    el.removeEventListener('pointermove', onMove);
    cancelAnimationFrame(raf);
  };
}

/** Mount every motion section under `root` that isn't mounted yet. Returns a cleanup. */
export function mountMotion(root?: ParentNode, options: MotionOptions = {}): Cleanup {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  root ??= document;
  const o: Required<MotionOptions> = {
    reducedMotion: options.reducedMotion ?? mq('(prefers-reduced-motion: reduce)'),
    scrollTimelines: options.scrollTimelines ?? (typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: view()') === true),
  };
  const s = scroller();
  const cleanups: Cleanup[] = [];
  root.querySelectorAll<HTMLElement>('[data-lw-motion]').forEach((el) => {
    if (el.dataset.lwMounted) return;
    el.dataset.lwMounted = 'true';
    const type = el.dataset.lwMotion;
    let c: Cleanup = () => {};
    if (type === 'parallax_hero') c = parallax(el, s, o);
    else if (type === 'pinned_sequence') c = o.reducedMotion ? () => {} : pinned(el);
    else if (type === 'exploded_view') c = exploded(el, s, o);
    else if (type === 'image_sequence') c = sequence(el, s, o);
    else if (type === 'counters') c = counters(el, o);
    else if (type === 'story_band') c = band(el, s, o);
    else if (type === 'colour_switcher') c = colours(el);
    else if (type === 'feature_spotlight') c = spotlight(el, o);
    cleanups.push(() => {
      c();
      delete el.dataset.lwMounted;
    });
  });
  s.request();
  return () => {
    cleanups.forEach((c) => c());
    s.stop();
  };
}
