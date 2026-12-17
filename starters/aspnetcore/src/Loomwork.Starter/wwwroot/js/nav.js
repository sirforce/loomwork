/*
 * The responsive header (same behaviour as the JavaScript starters' nav.ts): one row when the logo, links and
 * actions fit, else the "Menu" button opens the links under the header. Esc, a click outside, following a link or
 * tabbing out closes it (Esc returns focus to the button); the page doesn't scroll behind it while it is open.
 * The server sets data-nav-fit (NavLayout.Fit) so CSS starts with the right layout; this measures the real one.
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

    /** One row if everything fits, else the menu button. Measured with the one-row layout applied. */
    const measure = () => {
      const was = header.getAttribute('data-nav-compact');
      header.setAttribute('data-nav-compact', 'false');
      const fits = list.scrollWidth <= list.clientWidth + 1 && row.scrollWidth <= row.clientWidth + 1;
      const compact = !fits;
      header.setAttribute('data-nav-compact', compact ? 'true' : 'false');
      if (!compact && isOpen()) setOpen(false);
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

    measure();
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
