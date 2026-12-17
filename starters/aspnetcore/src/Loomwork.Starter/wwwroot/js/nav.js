/*
 * The responsive header (same behaviour as the JavaScript starters' nav.ts): one row when the logo, links and
 * actions fit, else the "Menu" button opens the links under the header. Esc, a click outside, following a link or
 * tabbing out closes it (Esc returns focus to the button); the page doesn't scroll behind it while it is open.
 * The server sets data-nav-fit (NavLayout.Fit) so CSS starts with the right layout; this measures the real one.
 * Without JavaScript two links stand in for the button ("Menu" to #site-header, which opens the menu while the header
 * is the CSS :target, and "Close menu" to #site-menu, which takes the target off it); this marks the header data-nav-enhanced so CSS swaps the button in, and a menu the links opened
 * stays open as the button's.
 */
(() => {
  'use strict';

  function enhanceNav(header) {
    const toggle = header.querySelector('[data-lw-nav-toggle]');
    const menu = header.querySelector('[data-lw-nav-menu]');
    if (!toggle || !menu) return () => {};
    const doc = header.ownerDocument;
    const win = doc.defaultView;
    const list = menu.querySelector('[data-lw-nav-list]') ?? menu;
    const row = header.querySelector('[data-lw-nav-row]') ?? toggle.parentElement ?? header;
    const cleanups = [];
    const on = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      cleanups.push(() => target.removeEventListener(type, fn, opts));
    };

    const isOpen = () => toggle.getAttribute('aria-expanded') === 'true';
    /** Is the button on screen? (A theme can show it even when the links would fit, e.g. the minimal header.) */
    const toggleShown = () =>
      typeof toggle.getClientRects === 'function' ? toggle.getClientRects().length > 0 : header.getAttribute('data-nav-compact') === 'true';
    const setOpen = (open, { focusToggle = false } = {}) => {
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
    on(doc, 'keydown', (e) => {
      if (e.key === 'Escape' && isOpen()) {
        e.preventDefault();
        setOpen(false, { focusToggle: true });
      }
    });
    on(doc, 'click', (e) => {
      const target = e.target;
      if (isOpen() && target && !header.contains(target)) setOpen(false);
    });
    on(menu, 'click', (e) => {
      const link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (link && isOpen()) setOpen(false);
    });
    on(header, 'focusout', (e) => {
      const next = e.relatedTarget;
      if (isOpen() && next && !header.contains(next)) setOpen(false);
    });

    // Take over from the no-JavaScript links: CSS now ignores :target. A menu they opened stays open, as ours.
    const headerId = header.getAttribute('id');
    const fromHash = !!win && !!headerId && win.location.hash === '#' + headerId;
    // Remembered on the element for one re-run (same rule as the JavaScript starters' nav.ts).
    const opened = fromHash || header.hasAttribute('data-nav-handover');
    if (fromHash) header.setAttribute('data-nav-handover', '');
    else header.removeAttribute('data-nav-handover');
    const active = doc.activeElement;
    const fallbackFocused = !!active && !!active.hasAttribute && active.hasAttribute('data-lw-nav-fallback');
    header.setAttribute('data-nav-enhanced', '');
    cleanups.push(() => header.removeAttribute('data-nav-enhanced'));
    measure();
    if (opened && toggleShown()) setOpen(true);
    if (fromHash) {
      try {
        win.history.replaceState(win.history.state, '', win.location.pathname + win.location.search);
      } catch (e) {
        // A sandboxed frame may refuse; the menu still works.
      }
    }
    if (fallbackFocused) toggle.focus();
    let lastWidth = -1;
    const RO = win && win.ResizeObserver;
    if (RO) {
      const ro = new RO((entries) => {
        const width = Math.round(entries[0] ? entries[0].contentRect.width : 0);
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
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(() => measure()).catch(() => {});

    return () => {
      for (const fn of cleanups.splice(0)) fn();
      if (isOpen()) setOpen(false);
    };
  }

  const start = () => document.querySelectorAll('[data-lw-nav]').forEach((header) => enhanceNav(header));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
