/**
 * In-page checks for the responsive audit. Every function here runs inside the browser via page.evaluate,
 * so each one is self-contained (no closures over module scope).
 */

/** Layout checks at the current scroll position. opts: { touch, phase: 'top' | 'bottom' } */
export function layoutChecks(opts) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const deviceWidth = opts.deviceWidth ?? vw;
  const issues = [];
  const add = (type, el, detail = {}) => issues.push({ type, selector: el ? describe(el) : null, ...detail });

  function describe(el) {
    const parts = [];
    let node = el;
    for (let depth = 0; node && node.nodeType === 1 && depth < 4; depth++, node = node.parentElement) {
      let s = node.tagName.toLowerCase();
      if (node.id) s += `#${node.id}`;
      const cls = [...node.classList].filter((c) => !/^(svelte-|astro-|data-v-|__)/.test(c)).slice(0, 2);
      if (cls.length) s += `.${cls.join('.')}`;
      parts.unshift(s);
      if (node.id || node.tagName === 'MAIN' || node.tagName === 'HEADER' || node.tagName === 'FOOTER') break;
    }
    return parts.join(' > ');
  }
  function visible(el) {
    if (!el.isConnected) return false;
    if (el.closest('[hidden], details:not([open]) > :not(summary), [aria-hidden="true"], [inert]')) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function srOnly(el) {
    const r = el.getBoundingClientRect();
    if (r.width <= 2 && r.height <= 2) return true;
    const cs = getComputedStyle(el);
    return cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath === 'inset(50%)';
  }
  /** The nearest ancestor (below body) that clips horizontally, if any. */
  function clipper(el) {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox !== 'visible') return p;
    }
    return null;
  }
  /** The nearest fixed or sticky ancestor-or-self, if any. */
  function pinned(el) {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const pos = getComputedStyle(p).position;
      if (pos === 'fixed' || pos === 'sticky') return p;
    }
    return null;
  }
  const rectsIntersect = (a, b, tol = 2) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > tol && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;

  const all = [...document.body.querySelectorAll('*')].filter((el) => !['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'BR', 'svg', 'path'].includes(el.tagName));

  // 1. Horizontal overflow (page wider than the viewport, or content cut off by an overflow-x: hidden page).
  if (opts.phase === 'top') {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta || !/width=device-width/.test(meta.getAttribute('content') ?? '')) add('viewport-meta', null);
    const scrollWidth = document.documentElement.scrollWidth;
    const offenders = new Set();
    const limit = Math.min(vw, deviceWidth);
    for (const el of all) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right <= limit + 1 && r.left >= -1) continue;
      if (r.right <= 0) continue; // parked off the left edge (skip links): not scrollable, not visible
      if (cs.position === 'fixed' && (r.left >= limit || r.right <= 0)) continue; // parked off-screen drawers
      if (el.closest('[aria-hidden="true"]') && clipper(el)) continue;
      const c = clipper(el);
      if (c) {
        const cr = c.getBoundingClientRect();
        if (cr.right <= limit + 1 && cr.left >= -1) continue; // clipped inside a box that fits
      }
      if (srOnly(el)) continue;
      offenders.add(el);
    }
    const roots = [...offenders].filter((el) => !offenders.has(el.parentElement));
    // On phones, content wider than the device widens the layout viewport (the page zooms out).
    if (scrollWidth > vw + 1 || roots.length || vw > deviceWidth + 1) {
      add('horizontal-overflow', null, {
        scrollWidth,
        viewport: deviceWidth,
        layoutViewport: vw,
        offenders: roots.slice(0, 8).map((el) => {
          const r = el.getBoundingClientRect();
          return { selector: describe(el), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) };
        }),
      });
    }
  }

  // 2. Overlapping text and text running out of its box in key components.
  if (opts.phase === 'top') {
    const KEY = 'header, footer, nav, form, address, dl, .demo-bar, .lw-banner, .lw-share, .lw-social, [class*="card"], [class*="contact"], [class*="details"], [class*="notice"], [class*="badge"], [class*="player"], [class*="cart"]';
    const boxes = [];
    const seen = new Set();
    for (const comp of document.querySelectorAll(KEY)) {
      if (!visible(comp)) continue;
      const walker = document.createTreeWalker(comp, NodeFilter.SHOW_TEXT);
      let count = 0;
      for (let n = walker.nextNode(); n && count < 300; n = walker.nextNode()) {
        if (seen.has(n) || !n.textContent.trim()) continue;
        seen.add(n);
        const owner = n.parentElement;
        if (!owner || !visible(owner) || srOnly(owner)) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 1 || r.height < 1) continue;
          boxes.push({ owner, r, text: n.textContent.trim().slice(0, 40) });
          count++;
        }
      }
    }
    const reported = new Set();
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (a.owner === b.owner || a.owner.contains(b.owner) || b.owner.contains(a.owner)) continue;
        // Content scrolling under a fixed bar is not a layout overlap (covered-by-fixed checks what matters).
        if (pinned(a.owner) !== pinned(b.owner)) continue;
        if (!rectsIntersect(a.r, b.r, 3)) continue;
        const key = `${describe(a.owner)}|${describe(b.owner)}`;
        if (reported.has(key)) continue;
        reported.add(key);
        add('text-overlap', a.owner, { other: describe(b.owner), text: a.text, otherText: b.text });
      }
    }
    // Text wider than its block: long words/emails running past their column.
    const overflowed = new Set();
    for (const { owner, r, text } of boxes) {
      let block = owner;
      while (block && getComputedStyle(block).display.startsWith('inline')) block = block.parentElement;
      if (!block || overflowed.has(block)) continue;
      const br = block.getBoundingClientRect();
      if (r.right > br.right + 3 || r.left < br.left - 3) {
        const c = clipper(owner);
        const cs = getComputedStyle(block);
        if (cs.textOverflow === 'ellipsis' || (c && c.contains(block) && c !== block && getComputedStyle(c).overflowX === 'auto')) continue;
        overflowed.add(block);
        add('text-out-of-box', block, { text, by: Math.round(Math.max(r.right - br.right, br.left - r.left)) });
      }
    }
  }

  // 3. Header nav items wrapped onto two lines.
  if (opts.phase === 'top') {
    const header = document.querySelector('header.site-header, body > header, header[role="banner"], .site-header, header');
    if (header) {
      for (const a of header.querySelectorAll('nav a, nav button, .cart-link, a.brand, .brand')) {
        if (!visible(a)) continue;
        // Lines of text only (a logo image next to the name is not a second line).
        const lines = new Set();
        const tw = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
        for (let t = tw.nextNode(); t; t = tw.nextNode()) {
          if (!t.textContent.trim()) continue;
          const range = document.createRange();
          range.selectNodeContents(t);
          for (const r of range.getClientRects()) if (r.width > 1) lines.add(Math.round(r.top));
        }
        if (lines.size > 1 && a.textContent.trim().length < 40) add('nav-item-wrapped', a, { text: a.textContent.trim() });
      }
      // Anything in the header cut off at the edges of the viewport.
      for (const el of header.querySelectorAll('a, button, summary, input')) {
        if (!visible(el)) continue;
        const r = el.getBoundingClientRect();
        if (getComputedStyle(el).position === 'fixed' && (r.left >= vw || r.right <= 0)) continue;
        if (el.closest('[aria-hidden="true"]')) continue;
        if (r.right > vw + 1 || r.left < -1) add('header-control-offscreen', el, { left: Math.round(r.left), right: Math.round(r.right) });
      }
    }
  }

  // 3b. The demo bar keeps to two lines.
  if (opts.phase === 'top') {
    const bar = [...document.querySelectorAll('.demo-bar p, .demo-banner p')].find(visible);
    if (bar) {
      const cs = getComputedStyle(bar);
      const lh = cs.lineHeight === 'normal' ? parseFloat(cs.fontSize) * 1.2 : parseFloat(cs.lineHeight);
      const h = bar.getBoundingClientRect().height - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const lines = Math.round(h / lh);
      if (lines > 2) add('demo-bar-lines', bar, { lines });
    }
  }

  // 3c. Notification banners (spec 061) fit the screen; a collapsed one is a single line.
  if (opts.phase === 'top') {
    for (const b of document.querySelectorAll('.lw-banner')) {
      if (!visible(b)) continue;
      const r = b.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) add('banner-overflow', b, { left: Math.round(r.left), right: Math.round(r.right) });
      const label = b.querySelector('.lw-banner__collapsed');
      if (label && visible(label) && label.scrollHeight > label.clientHeight + 2) add('banner-collapsed-lines', label);
    }
  }

  // 3d. Share bar and social links (spec 062) stay inside the screen on every width.
  if (opts.phase === 'top' || opts.phase === 'bottom') {
    for (const el of document.querySelectorAll('.lw-share, .lw-social')) {
      if (!visible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.right > vw + 1) add('social-overflow', el, { left: Math.round(r.left), right: Math.round(r.right) });
    }
  }

  // 4. Tap targets (touch devices): 44×44 CSS px, inline links in running text excepted.
  if (opts.touch && opts.phase === 'top') {
    const SEL = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [tabindex]:not([tabindex="-1"])';
    for (const el of document.querySelectorAll(SEL)) {
      if (!visible(el) || srOnly(el)) continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      let r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      // A stretched link (::after covering its card) is as big as the card.
      const after = getComputedStyle(el, '::after');
      if (after.content !== 'none' && after.content !== 'normal' && after.position === 'absolute') {
        let cb = el.parentElement;
        while (cb && cb !== document.body && getComputedStyle(cb).position === 'static') cb = cb.parentElement;
        if (cb) {
          const cr = cb.getBoundingClientRect();
          if (cr.width >= r.width && cr.height >= r.height) r = cr;
        }
      }
      if (el.tagName === 'A' && cs.display === 'inline') {
        let block = el.parentElement;
        while (block && getComputedStyle(block).display.startsWith('inline')) block = block.parentElement;
        const own = el.textContent.trim().length;
        const total = (block?.textContent ?? '').trim().length;
        if (total > own + 3) continue; // a link inside a sentence (WCAG 2.5.8 inline exception)
      }
      if (el.tagName === 'INPUT' && /checkbox|radio/.test(el.type)) {
        const label = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null);
        if (label) {
          const lr = label.getBoundingClientRect();
          r = { width: Math.max(r.right, lr.right) - Math.min(r.left, lr.left), height: Math.max(r.bottom, lr.bottom) - Math.min(r.top, lr.top) };
        }
      }
      if (r.width < 43.5 || r.height < 43.5) add('tap-target-small', el, { width: Math.round(r.width), height: Math.round(r.height), text: (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30) });
    }
    for (const el of document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), select, textarea')) {
      if (!visible(el)) continue;
      if (parseFloat(getComputedStyle(el).fontSize) < 16) add('input-zoom', el, { fontSize: getComputedStyle(el).fontSize });
    }
  }

  // 5. Text smaller than 12px.
  if (opts.phase === 'top') {
    const small = new Map();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent.trim()) continue;
      const el = n.parentElement;
      if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size >= 11.5) continue;
      if (!visible(el) || srOnly(el)) continue;
      const key = describe(el);
      if (!small.has(key)) small.set(key, { el, size, text: n.textContent.trim().slice(0, 30) });
    }
    for (const { el, size, text } of small.values()) add('text-small', el, { fontSize: size, text });
  }

  // 6. Images: broken, or wider than their container / the viewport.
  if (opts.phase === 'top') {
    for (const img of document.querySelectorAll('img')) {
      const r = img.getBoundingClientRect();
      if (img.closest('[hidden]') || getComputedStyle(img).display === 'none') continue;
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (src && img.complete && img.naturalWidth === 0) add('image-broken', img, { src: src.slice(0, 160) });
      if (r.width === 0) continue;
      const parent = img.parentElement;
      const pr = parent?.getBoundingClientRect();
      const c = clipper(img);
      if (c && c.getBoundingClientRect().right <= vw + 1) continue;
      if (r.right > vw + 1 || (pr && pr.width > 0 && r.width > pr.width + 2 && getComputedStyle(parent).display !== 'contents')) add('image-overflow', img, { width: Math.round(r.width), container: pr ? Math.round(pr.width) : null });
    }
  }

  // 7. Fixed and sticky elements: overlapping each other, or covering controls.
  const fixed = all.filter((el) => {
    const cs = getComputedStyle(el);
    const p = cs.position;
    if (p !== 'fixed' && p !== 'sticky') return false;
    if (!visible(el)) return false;
    const r = el.getBoundingClientRect();
    // A sticky element is pinned only while it sits at its sticky offset; otherwise it scrolls like content.
    if (p === 'sticky' && cs.top !== 'auto' && Math.abs(r.top - parseFloat(cs.top)) > 1.5) return false;
    return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
  });
  const topFixed = fixed.filter((el) => !fixed.some((o) => o !== el && o.contains(el)));
  for (let i = 0; i < topFixed.length; i++) {
    for (let j = i + 1; j < topFixed.length; j++) {
      const a = topFixed[i].getBoundingClientRect();
      const b = topFixed[j].getBoundingClientRect();
      if (!rectsIntersect(a, b, 2)) continue;
      // A pinned stage inside the content passing under the bottom pill is content under chrome, not chrome on chrome.
      const inMain = (el) => !!el.closest('main');
      if ((inMain(topFixed[i]) && b.top > vh / 2) || (inMain(topFixed[j]) && a.top > vh / 2)) continue;
      add('fixed-overlap', topFixed[i], { other: describe(topFixed[j]), phase: opts.phase });
    }
  }
  // Controls a visitor needs: header and footer controls, form fields and buttons in main.
  const scope = opts.phase === 'top' ? 'header a, header button, header summary, main a, main button, main input, main select, main textarea' : 'footer a, footer button, main a, main button, main input, main select, main textarea';
  const reportedCover = new Set();
  for (const el of document.querySelectorAll(scope)) {
    if (!visible(el) || srOnly(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > vh || r.left < 0 || r.right > vw) continue;
    // Ignore controls inside a fixed/sticky element (they are on top by design) and under the header when sticky.
    if (fixed.some((f) => f.contains(el))) continue;
    const points = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + Math.min(6, r.width / 2), r.top + r.height / 2],
      [r.right - Math.min(6, r.width / 2), r.top + r.height / 2],
    ];
    let coverer = null;
    for (const [x, y] of points) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || el.contains(hit) || hit.contains(el)) continue;
      const cover = fixed.find((f) => f.contains(hit));
      if (!cover) continue;
      // Top of the page: bars pinned to the top must not cover anything (nothing has scrolled under them yet).
      // Bottom of the page: bars pinned to the bottom must leave room for the last controls.
      const cr = cover.getBoundingClientRect();
      const anchoredTop = cr.top <= vh / 2;
      if (opts.phase === 'top' ? anchoredTop : !anchoredTop) { coverer = cover; break; }
    }
    if (!coverer) continue;
    const key = `${describe(coverer)}`;
    if (reportedCover.has(key)) continue;
    reportedCover.add(key);
    add('covered-by-fixed', el, { by: describe(coverer), phase: opts.phase, text: el.textContent.trim().slice(0, 30) });
  }

  return { issues, fixed: topFixed.map(describe) };
}

/** The header's main navigation: inline, or behind a toggle. Returns facts; the runner drives the toggle. */
export function navFacts() {
  const header = document.querySelector('header.site-header, .site-header, body > header, header');
  if (!header) return { header: false };
  const vw = window.innerWidth;
  const isVisible = (el) => {
    if (el.closest('[hidden], details:not([open]) > :not(summary), [inert]')) return false;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    for (let p = el; p; p = p.parentElement) if (Number(getComputedStyle(p).opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0 && r.right <= vw + 1 && r.left >= -1)) return false;
    if (r.bottom > 0 && r.top < window.innerHeight) return true;
    // Below the fold inside a scrollable menu still counts as reachable.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const oy = getComputedStyle(p).overflowY;
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) {
        const pr = p.getBoundingClientRect();
        return pr.top < window.innerHeight && pr.bottom > 0;
      }
    }
    return false;
  };
  const hrefs = new Set();
  for (const a of header.querySelectorAll('nav a[href]')) hrefs.add(new URL(a.href).pathname);
  const visibleHrefs = new Set();
  for (const a of header.querySelectorAll('nav a[href]')) if (isVisible(a)) visibleHrefs.add(new URL(a.href).pathname);
  const toggles = [...header.querySelectorAll('button[aria-expanded], summary, button[aria-controls]')].filter(isVisible);
  const t = toggles[0];
  const tr = t?.getBoundingClientRect();
  return {
    header: true,
    total: hrefs.size,
    visible: visibleHrefs.size,
    toggle: t
      ? { tag: t.tagName.toLowerCase(), expanded: t.getAttribute('aria-expanded'), controls: t.getAttribute('aria-controls'), name: (t.getAttribute('aria-label') || t.textContent || '').trim().slice(0, 30), width: Math.round(tr.width), height: Math.round(tr.height) }
      : null,
  };
}
