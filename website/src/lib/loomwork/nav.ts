/**
 * The site header's main navigation, responsive. Framework-neutral; identical in all four JavaScript starters
 * and the website.
 *
 * Wide screens show the logo, the links and the actions (cart) on one row. When they don't fit, the links move
 * behind a "Menu" button: a disclosure (aria-expanded, aria-controls) whose menu opens under the header. Esc,
 * a click outside, following a link or tabbing out of the header closes it (Esc returns focus to the button);
 * the page behind doesn't scroll while it is open.
 *
 * Before any JavaScript runs, CSS picks the layout from `data-nav-fit` (a size class the server estimates from the
 * labels, see navFit) and a media query; in the browser, enhanceNav measures the real row and sets
 * `data-nav-compact="true|false"`, which wins.
 *
 * Without JavaScript (switched off, blocked, or not loaded yet) the button can't work, so the header also renders two
 * links in its place (navFallbackAttrs): "Menu" goes to the header itself (#HEADER), and CSS opens the menu while the
 * header is the :target; "Close menu" goes to the menu (#ID), which moves the target off the header. Targeting the
 * header needs no :has() and doesn't scroll a sticky header's page. The links look exactly like the button, so
 * nothing moves when enhanceNav marks the header `data-nav-enhanced` and CSS swaps the button in; a menu the links
 * opened stays open as the button's.
 *
 * Markup contract (every header follows it):
 *   <header id="HEADER" data-lw-nav data-nav-fit="…">
 *     <a class="nav-toggle" href="#HEADER" data-lw-nav-fallback="open">Menu</a>
 *     <a class="nav-toggle" href="#ID" data-lw-nav-fallback="close" aria-label="Close menu">Menu</a>
 *     <button type="button" data-lw-nav-toggle aria-expanded="false" aria-controls="ID">Menu</button>
 *     <nav id="ID" data-lw-nav-menu><ul data-lw-nav-list>…links…</ul></nav>
 *     <div data-lw-nav-row>…</div>    (optional: the element holding the one-row layout; default: the toggle's parent)
 *   </header>
 */

/** Size classes, from the narrowest one-row header to the widest; each is the min width (px) it needs. */
export const NAV_FITS = [
  ['sm', 640],
  ['md', 768],
  ['lg', 1024],
  ['xl', 1280],
  ['2xl', 1536],
  ['3xl', 1920],
] as const;
export type NavFit = (typeof NAV_FITS)[number][0] | 'never';

/**
 * Estimate the width a one-row header needs (logo and name, every link, the actions) and return the smallest
 * size class it fits in. The browser measures for real; this only avoids a flash of the wrong layout.
 */
export function navFit(brand: string, labels: string[], actions: string[] = []): NavFit {
  const chars = (s: string) => [...s].length;
  const brandWidth = 40 + 10 + chars(brand) * 10.5; // logo, gap, bold name
  const linkWidth = labels.reduce((sum, l) => sum + chars(l) * 8.6 + 24, 0); // 0.95rem text plus padding and gap
  const actionWidth = actions.reduce((sum, a) => sum + chars(a) * 8.6 + 48, 0);
  const needed = brandWidth + linkWidth + actionWidth + 2 * 16 /* gaps */ + 40; /* container padding */
  for (const [fit, width] of NAV_FITS) if (needed <= width) return fit;
  return 'never';
}

/** The menu's open state, for the server render and the toggle's label. */
export function navToggleAttrs(menuId: string, open = false) {
  return { 'aria-expanded': open ? 'true' : 'false', 'aria-controls': menuId } as const;
}

/**
 * The no-JavaScript stand-ins for the button: a link to the header that opens the menu (header:target) and one to
 * the menu that closes it. Both show the button's icon and visible label; the close link's accessible name says what
 * it does (`closeLabel`, translated by starters with interface strings).
 */
export function navFallbackAttrs(headerId: string, menuId: string, closeLabel = 'Close menu') {
  return {
    open: { href: `#${headerId}`, 'data-lw-nav-fallback': 'open' },
    close: { href: `#${menuId}`, 'data-lw-nav-fallback': 'close', 'aria-label': closeLabel },
  } as const;
}

type Cleanup = () => void;

/** Wire up a header that follows the markup contract. Returns a cleanup function (for SPA unmounts). */
export function enhanceNav(header: HTMLElement): Cleanup {
  const toggle = header.querySelector<HTMLElement>('[data-lw-nav-toggle]');
  const menu = header.querySelector<HTMLElement>('[data-lw-nav-menu]');
  if (!toggle || !menu) return () => {};
  const doc = header.ownerDocument;
  const win = doc.defaultView;
  const list = menu.querySelector<HTMLElement>('[data-lw-nav-list]') ?? menu;
  const row = header.querySelector<HTMLElement>('[data-lw-nav-row]') ?? toggle.parentElement ?? header;
  const cleanups: Cleanup[] = [];
  const on = (target: EventTarget, type: string, fn: (e: any) => void, opts?: AddEventListenerOptions) => {
    target.addEventListener(type, fn, opts);
    cleanups.push(() => target.removeEventListener(type, fn, opts));
  };

  const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
  /** Is the button on screen? (A theme can show it even when the links would fit, e.g. the minimal header.) */
  const toggleShown = () =>
    typeof toggle.getClientRects === 'function' ? toggle.getClientRects().length > 0 : header.getAttribute('data-nav-compact') === 'true';
  const setOpen = (open: boolean, { focusToggle = false } = {}) => {
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      header.setAttribute('data-nav-open', '');
      const bottom = header.getBoundingClientRect().bottom;
      header.style.setProperty('--lw-nav-top', `${Math.max(0, Math.round(bottom))}px`);
      doc.documentElement.classList.add('lw-nav-locked');
    } else {
      header.removeAttribute('data-nav-open');
      doc.documentElement.classList.remove('lw-nav-locked');
      if (focusToggle) toggle.focus();
    }
  };

  /**
   * One row if everything fits, else the menu button. Measured with the one-row layout applied, and with the menu
   * closed (the open panel stacks the links, so they would always seem to fit); nothing is painted in between.
   */
  const measure = () => {
    const was = header.getAttribute('data-nav-compact');
    const open = header.hasAttribute('data-nav-open');
    if (open) header.removeAttribute('data-nav-open');
    header.setAttribute('data-nav-compact', 'false');
    const fits = list.scrollWidth <= list.clientWidth + 1 && row.scrollWidth <= row.clientWidth + 1;
    if (open) header.setAttribute('data-nav-open', '');
    const compact = !fits;
    header.setAttribute('data-nav-compact', compact ? 'true' : 'false');
    if (isOpen() && !toggleShown()) setOpen(false);
    return was !== String(compact);
  };

  on(toggle, 'click', () => setOpen(!isOpen()));
  on(doc, 'keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && isOpen()) {
      e.preventDefault();
      setOpen(false, { focusToggle: true });
    }
  });
  on(doc, 'click', (e: MouseEvent) => {
    const target = e.target as Node | null;
    if (isOpen() && target && !header.contains(target)) setOpen(false);
  });
  on(menu, 'click', (e: MouseEvent) => {
    const link = (e.target as Element | null)?.closest?.('a[href]');
    if (link && isOpen()) setOpen(false);
  });
  on(header, 'focusout', (e: FocusEvent) => {
    const next = e.relatedTarget as Node | null;
    if (isOpen() && next && !header.contains(next)) setOpen(false);
  });

  // Take over from the no-JavaScript links: CSS now ignores :target. A menu they opened stays open, as ours.
  const headerId = header.getAttribute('id');
  const fromHash = !!win && !!headerId && win.location?.hash === `#${headerId}`;
  // Remembered on the element for one re-run: React strict mode cleans up and enhances again straight away.
  const opened = fromHash || header.hasAttribute('data-nav-handover');
  if (fromHash) header.setAttribute('data-nav-handover', '');
  else header.removeAttribute('data-nav-handover');
  const fallbackFocused = (doc.activeElement as Element | null)?.hasAttribute?.('data-lw-nav-fallback') ?? false;
  header.setAttribute('data-nav-enhanced', '');
  cleanups.push(() => header.removeAttribute('data-nav-enhanced'));
  measure();
  if (opened && toggleShown()) setOpen(true);
  if (fromHash) {
    try {
      win.history.replaceState(win.history.state, '', win.location.pathname + win.location.search);
    } catch {
      // A sandboxed frame may refuse; the menu still works.
    }
  }
  if (fallbackFocused) toggle.focus();
  let lastWidth = -1;
  const RO = (win as (Window & { ResizeObserver?: typeof ResizeObserver }) | null)?.ResizeObserver;
  if (RO) {
    const ro = new RO((entries) => {
      const width = Math.round(entries[0]?.contentRect.width ?? 0);
      if (width === lastWidth) return;
      lastWidth = width;
      measure();
    });
    ro.observe(header);
    cleanups.push(() => ro.disconnect());
  } else if (win) {
    on(win, 'resize', () => measure());
  }
  // Web fonts change the widths once they load.
  (doc as Document & { fonts?: FontFaceSet }).fonts?.ready?.then(() => measure()).catch(() => {});

  return () => {
    for (const fn of cleanups.splice(0)) fn();
    if (isOpen()) setOpen(false);
  };
}
