/*
 * Image lightbox: click an image to see it larger, zoom in and browse its group. Plain ES2020, no dependencies, no
 * build step; loaded with `defer` from Pages/Shared/_Layout.cshtml (an external 'self' script, so the strict CSP holds).
 * The same behaviour as the JavaScript starters' lightbox.ts; the server markup comes from Rendering/Lightbox.cs.
 *
 * Markup contract:
 * - `<a href data-lightbox>`: always opens in the lightbox. `data-lightbox="auto"` (what Lightbox.cs emits) only when
 *   the full image is meaningfully (1.25×) larger than it is shown; otherwise the link is switched off.
 * - `data-no-lightbox` on an image, a link or any ancestor opts out.
 * - Galleries (the images inside a `.gallery`, `.gallery-grid` or `[data-lightbox-group]` container, never a
 *   `.logo-grid`): every image is enlargeable whatever its alt text, unless it is tiny, and its caption is never
 *   empty ("Photo 2 of 5").
 * - `img[data-lightbox]` outside a link, and the images inside a `[data-lightbox-scope]` container, are wrapped here.
 * - Groups (Previous/Next, "3 of 8"): the links with the same `data-lightbox-group="name"`; otherwise the links inside
 *   the closest `[data-lightbox-group]` container, else the closest `article`, else `main`, else the page.
 * - Caption: the enclosing figure's figcaption, else `data-lightbox-caption`, else the alt text (in a gallery,
 *   else "Photo 2 of 5");
 *   `data-lightbox-credit` adds a credit line.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined' || window.__loomworkLightbox) return;

  var LABELS = {
    dialog: 'Image viewer',
    close: 'Close',
    previous: 'Previous image',
    next: 'Next image',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    loading: 'Loading the full image',
    enlarge: 'Enlarge image',
  };
  var MIN_GAIN = 1.25;
  var PAN_STEP = 80;
  var TRIGGER = 'a[data-lightbox]';
  var OPT_OUT = '[data-no-lightbox]';
  /** Containers whose images are a gallery (enlargeable without alt text); a logo grid never is. */
  var GALLERY = '.gallery, .gallery-grid, [data-lightbox-group]';
  var ICONS = {
    prev: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    zoom: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5M8 11h6M11 8v6"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function icon(paths) {
    return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>';
  }

  // ------------------------------------------------------------------------------------------------------------
  // Pure helpers
  // ------------------------------------------------------------------------------------------------------------

  /** Parse a srcset attribute (URLs may contain commas; descriptors are optional). */
  function parseSrcset(srcset) {
    var out = [];
    var s = srcset || '';
    var i = 0;
    while (i < s.length) {
      while (i < s.length && /[\s,]/.test(s[i])) i++;
      if (i >= s.length) break;
      var j = i;
      while (j < s.length && !/\s/.test(s[j])) j++;
      var url = s.slice(i, j);
      i = j;
      var descriptor = '';
      if (url.endsWith(',')) url = url.replace(/,+$/, '');
      else while (i < s.length && s[i] !== ',') descriptor += s[i++];
      if (!url) continue;
      var d = descriptor.trim();
      var w = /^(\d+)w$/i.exec(d);
      var x = /^(\d*\.?\d+)x$/i.exec(d);
      out.push({ url: url, w: w ? Number(w[1]) : null, x: x ? Number(x[1]) : d ? null : 1 });
    }
    return out;
  }

  /** The biggest candidate of a srcset: by width descriptor, else by density. */
  function largestCandidate(srcset) {
    var best = null;
    parseSrcset(srcset).forEach(function (c) {
      if (!best) best = c;
      else if (c.w !== null && (best.w === null || c.w > best.w)) best = c;
      else if (c.w === null && best.w === null && (c.x == null ? 1 : c.x) > (best.x == null ? 1 : best.x)) best = c;
    });
    return best;
  }

  function largestSource(src, srcset) {
    var big = largestCandidate(srcset);
    return (big && big.url) || src || '';
  }

  function isVector(url) { return /\.svg(?:[?#]|$)/i.test(url || ''); }
  function inGallery(el) { return !!el.closest(GALLERY) && !el.closest('.logo-grid'); }

  /** Caption of the index-th of count gallery images: its alt text, else "<title> — photo 2 of 5", else "Photo 2 of 5". */
  function galleryCaption(alt, title, index, count) {
    var own = (alt || '').trim();
    if (own) return own;
    var name = (title || '').trim();
    var position = count > 1 ? 'photo ' + (index + 1) + ' of ' + count : 'photo';
    return name ? name + ' — ' + position : position.charAt(0).toUpperCase() + position.slice(1);
  }

  function isEligible(i) {
    if (i.optedOut || i.inForeignLink) return false;
    if (i.marked === 'always') return true;
    if ((!i.alt.trim() && !i.gallery) || i.decorative) return false;
    if (i.vector) return true;
    if (!i.largest || !i.largest.width || !i.rendered.width) return true; // unknown yet: decide again once loaded
    return i.largest.width >= i.rendered.width * MIN_GAIN || (!!i.rendered.height && i.largest.height >= i.rendered.height * MIN_GAIN);
  }

  function counterText(index, count) { return (index + 1) + ' of ' + count; }
  function announceText(index, count, caption) {
    return (count > 1 ? 'Image ' + (index + 1) + ' of ' + count : 'Image') + (caption ? ': ' + caption : '');
  }

  function step(index, count, by) {
    if (count <= 0) return 0;
    return (((index + by) % count) + count) % count;
  }

  /** What a key does: arrows browse the group, or pan while zoomed; Esc closes; Z, +, - zoom. */
  function keyAction(key, s) {
    switch (key) {
      case 'Escape': case 'Esc': return 'close';
      case 'ArrowLeft': case 'Left': return s.zoomed ? 'pan-left' : s.count > 1 ? 'prev' : null;
      case 'ArrowRight': case 'Right': return s.zoomed ? 'pan-right' : s.count > 1 ? 'next' : null;
      case 'ArrowUp': case 'Up': return s.zoomed ? 'pan-up' : null;
      case 'ArrowDown': case 'Down': return s.zoomed ? 'pan-down' : null;
      case 'Home': return !s.zoomed && s.count > 1 ? 'first' : null;
      case 'End': return !s.zoomed && s.count > 1 ? 'last' : null;
      case 'z': case 'Z': return 'zoom';
      case '+': case '=': return s.zoomed ? null : 'zoom';
      case '-': case '_': return s.zoomed ? 'zoom' : null;
      default: return null;
    }
  }

  /** Zoom factor: 2×, or the image's natural size when that is smaller; vectors always 2×. 1 means "can't zoom". */
  function zoomScale(natural, fitted, vector) {
    if (!fitted.width || !fitted.height) return 1;
    if (vector) return 2;
    if (!natural || !natural.width) return 1;
    var r = Math.min(natural.width / fitted.width, natural.height ? natural.height / fitted.height : Infinity);
    var s = Math.min(2, r);
    return s < 1.1 ? 1 : Math.round(s * 1000) / 1000;
  }

  /** Keep a zoomed image covering the viewport: it can't be dragged past its edges (or off centre when smaller). */
  function clampPan(pan, fitted, scale, viewport) {
    var maxX = Math.max(0, (fitted.width * scale - viewport.width) / 2);
    var maxY = Math.max(0, (fitted.height * scale - viewport.height) / 2);
    function c(v, m) { return m === 0 ? 0 : Math.min(m, Math.max(-m, v)); }
    return { x: c(pan.x, maxX), y: c(pan.y, maxY) };
  }

  /** Zoom in at a point (relative to the image's centre, unscaled), keeping that point under the pointer. */
  function zoomAt(point, fitted, scale, viewport) {
    return clampPan({ x: -point.x * (scale - 1), y: -point.y * (scale - 1) }, fitted, scale, viewport);
  }

  function panBy(action, pan) {
    switch (action) {
      case 'pan-left': return { x: pan.x + PAN_STEP, y: pan.y };
      case 'pan-right': return { x: pan.x - PAN_STEP, y: pan.y };
      case 'pan-up': return { x: pan.x, y: pan.y + PAN_STEP };
      case 'pan-down': return { x: pan.x, y: pan.y - PAN_STEP };
      default: return pan;
    }
  }

  /** A horizontal swipe browses the group (left → next); ignored while zoomed (dragging pans instead). */
  function swipeAction(dx, dy, zoomed) {
    if (zoomed || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
    return dx < 0 ? 'next' : 'prev';
  }

  /** Two taps within 300 ms and 30 px make a double tap. */
  function isDoubleTap(prev, next) {
    return !!prev && next.t - prev.t < 300 && Math.hypot(next.x - prev.x, next.y - prev.y) < 30;
  }

  // ------------------------------------------------------------------------------------------------------------
  // Controller: the viewer's state and behaviour, over the view below
  // ------------------------------------------------------------------------------------------------------------

  function createController(view) {
    var items = [];
    var index = 0;
    var open = false;
    var zoomed = false;
    var scale = 1;
    var pan = { x: 0, y: 0 };
    var natural = null;

    function current() { return items[index]; }
    function maxScale() {
      var item = current();
      if (!item) return 1;
      return zoomScale(natural || item.size, view.measure().fitted, isVector(item.href));
    }
    function apply() {
      view.transform(zoomed ? scale : 1, zoomed ? pan : { x: 0, y: 0 });
      view.setZoomable(maxScale() > 1, zoomed);
    }
    function unzoom() {
      zoomed = false;
      scale = 1;
      pan = { x: 0, y: 0 };
    }
    function show() {
      var item = current();
      if (!item) return;
      unzoom();
      natural = item.size;
      view.render(item, index, items.length);
      view.announce(announceText(index, items.length, item.caption || item.alt));
      apply();
    }

    var c = {
      open: function (list, at) {
        if (!list.length) return;
        items = list;
        index = Math.min(Math.max(0, at), list.length - 1);
        if (!open) view.show();
        open = true;
        show();
      },
      close: function () {
        if (!open) return;
        view.hide();
        c.closed();
      },
      closed: function () {
        if (!open) return;
        open = false;
        unzoom();
        var item = current();
        if (item && item.trigger) item.trigger.focus({ preventScroll: true });
      },
      go: function (i) {
        if (!open || !items.length) return;
        index = ((i % items.length) + items.length) % items.length;
        show();
      },
      act: function (action, at) {
        if (!open) return;
        switch (action) {
          case 'close': return c.close();
          case 'prev': return c.go(step(index, items.length, -1));
          case 'next': return c.go(step(index, items.length, 1));
          case 'first': return c.go(0);
          case 'last': return c.go(items.length - 1);
          case 'zoom': {
            if (zoomed) unzoom();
            else {
              var s = maxScale();
              if (s <= 1) return;
              var m = view.measure();
              zoomed = true;
              scale = s;
              pan = zoomAt(at || { x: 0, y: 0 }, m.fitted, s, m.viewport);
            }
            return apply();
          }
          default: {
            if (!zoomed) return;
            var mm = view.measure();
            pan = clampPan(panBy(action, pan), mm.fitted, scale, mm.viewport);
            return apply();
          }
        }
      },
      key: function (k) {
        var a = keyAction(k, { zoomed: zoomed, count: items.length });
        if (!open || !a) return false;
        c.act(a);
        return true;
      },
      loaded: function (n) {
        natural = n;
        apply();
      },
      drag: function (dx, dy) {
        if (!open || !zoomed) return;
        var m = view.measure();
        pan = clampPan({ x: pan.x + dx, y: pan.y + dy }, m.fitted, scale, m.viewport);
        apply();
      },
      state: function () {
        return { open: open, index: index, count: items.length, scale: zoomed ? scale : 1, zoomed: zoomed, pan: pan };
      },
    };
    return c;
  }

  // ------------------------------------------------------------------------------------------------------------
  // The page: switching links on and off, groups, captions
  // ------------------------------------------------------------------------------------------------------------

  function markedAs(el) {
    var v = el.getAttribute('data-lightbox');
    return v === null ? null : v === 'auto' ? 'auto' : 'always';
  }

  function numAttr(el, name) { return Number(el.getAttribute(name)) || 0; }

  function isDecorative(img) {
    return /^(presentation|none)$/i.test(img.getAttribute('role') || '') || img.getAttribute('aria-hidden') === 'true';
  }

  /** Known size of a trigger's largest source: its data attributes, else the loaded image when it is that source. */
  function largestSize(link, img) {
    var w = numAttr(link, 'data-lightbox-width');
    var h = numAttr(link, 'data-lightbox-height');
    if (w && h) return { width: w, height: h };
    if (!img || !img.complete || !img.naturalWidth) return null;
    var href = link.href || link.getAttribute('data-lightbox-href') || '';
    var shown = img.currentSrc || img.src;
    if (href && shown && href !== shown && !img.srcset) return null; // the link goes to a different (presumably bigger) file
    var big = largestCandidate(img.srcset);
    if (big && big.w) return { width: big.w, height: Math.round((big.w * img.naturalHeight) / img.naturalWidth) };
    return { width: img.naturalWidth, height: img.naturalHeight };
  }

  /** Wrap an image in a lightbox link (for HTML the server didn't wrap). */
  function wrapImage(img, marked) {
    var a = img.ownerDocument.createElement('a');
    a.href = largestSource(img.currentSrc || img.src, img.srcset);
    a.className = 'lw-lightbox-link';
    a.setAttribute('data-lightbox', marked === 'always' ? '' : 'auto');
    a.setAttribute('aria-label', img.alt.trim() ? LABELS.enlarge + ': ' + img.alt.trim() : LABELS.enlarge);
    var w = numAttr(img, 'data-lightbox-width');
    var h = numAttr(img, 'data-lightbox-height');
    if (w && h) {
      a.setAttribute('data-lightbox-width', String(w));
      a.setAttribute('data-lightbox-height', String(h));
    }
    img.replaceWith(a);
    a.append(img);
    return a;
  }

  /** Switch a link on or off (an `auto` link to an image that isn't bigger than shown is not worth a click). */
  function setActive(link, on) {
    var off = link.hasAttribute('data-lightbox-off');
    if (on && off) {
      link.setAttribute('href', link.getAttribute('data-lightbox-href') || '');
      var label = link.getAttribute('data-lightbox-label');
      if (label) link.setAttribute('aria-label', label);
      link.removeAttribute('data-lightbox-off');
    } else if (!on && !off) {
      link.setAttribute('data-lightbox-href', link.getAttribute('href') || '');
      var current = link.getAttribute('aria-label');
      if (current) link.setAttribute('data-lightbox-label', current);
      link.removeAttribute('href');
      link.removeAttribute('aria-label');
      link.setAttribute('data-lightbox-off', '');
    }
  }

  function evaluate(link) {
    var img = link.querySelector('img');
    var r = img ? img.getBoundingClientRect() : null;
    setActive(link, isEligible({
      marked: markedAs(link),
      optedOut: !!link.closest(OPT_OUT) || (!!img && img.hasAttribute('data-no-lightbox')),
      alt: img ? img.alt : link.getAttribute('aria-label') || '',
      inForeignLink: false,
      gallery: inGallery(link),
      decorative: !!img && isDecorative(img),
      rendered: { width: r ? r.width : 0, height: r ? r.height : 0 },
      largest: largestSize(link, img),
      vector: isVector(link.getAttribute('href') || link.getAttribute('data-lightbox-href') || ''),
    }));
  }

  /** Wrap marked or scoped images and switch `auto` links on or off. Safe to call again (after a resize). */
  function scan(root) {
    var scoped = Array.from(root.querySelectorAll('img[data-lightbox], [data-lightbox-scope] img'));
    if (root instanceof Element && root.matches('[data-lightbox-scope]')) scoped.push.apply(scoped, Array.from(root.querySelectorAll('img')));
    scoped.forEach(function (img) {
      if (img.closest('a, button, [role="button"]') || img.closest(OPT_OUT)) return;
      var marked = markedAs(img) || 'auto';
      if (marked === 'auto' && ((!img.alt.trim() && !inGallery(img)) || /^(presentation|none)$/i.test(img.getAttribute('role') || ''))) return;
      wrapImage(img, marked);
    });
    Array.from(root.querySelectorAll(TRIGGER)).forEach(evaluate);
  }

  function isActive(l) { return !l.hasAttribute('data-lightbox-off') && !!l.getAttribute('href') && !l.closest(OPT_OUT); }

  /** The links that browse together with `link`, in document order. */
  function groupFor(link) {
    var doc = link.ownerDocument;
    var named = link.getAttribute('data-lightbox-group');
    if (named) {
      return Array.from(doc.querySelectorAll(TRIGGER)).filter(function (l) { return l.getAttribute('data-lightbox-group') === named && isActive(l); });
    }
    var container = link.closest('[data-lightbox-group]') || link.closest('article') || link.closest('main') || doc.body;
    var own = link.closest('[data-lightbox-group]') || container;
    return Array.from(container.querySelectorAll(TRIGGER)).filter(function (l) {
      return !l.getAttribute('data-lightbox-group') && isActive(l) && (l.closest('[data-lightbox-group]') || container) === own;
    });
  }

  /**
   * The links to browse when `link` is clicked, and where to start. A group can list its images as `hidden` links (a
   * product gallery shows one image at a time): a visible link to the same image then opens at its hidden twin.
   */
  function openList(link) {
    var group = groupFor(link);
    if (group.indexOf(link) < 0) return { links: [link], index: 0 };
    var twin = group.find(function (l) { return l !== link && l.hidden && l.getAttribute('href') === link.getAttribute('href'); });
    if (!twin) return { links: group, index: group.indexOf(link) };
    var links = group.filter(function (l) { return l !== link; });
    return { links: links, index: links.indexOf(twin) };
  }

  /** Caption for a link: the figcaption of its own figure, `data-lightbox-caption`, or alt text; in a gallery never empty. */
  function captionFor(link) {
    var img = link.querySelector('img');
    var alt = img ? img.alt.trim() : '';
    var figure = link.closest('figure');
    // a figure's caption describes its image; a figure around a whole gallery doesn't describe each one
    var own = figure && figure.querySelectorAll(TRIGGER).length === 1;
    var figcaption = own && figure.querySelector('figcaption') ? (figure.querySelector('figcaption').textContent || '').replace(/\s+/g, ' ').trim() : '';
    var caption = figcaption || link.getAttribute('data-lightbox-caption') || alt;
    if (!caption && inGallery(link)) {
      // a gallery image without alt text or caption: "Photo 2 of 5"
      var group = groupFor(link);
      caption = galleryCaption('', null, Math.max(0, group.indexOf(link)), group.length);
    }
    var creditEl = figure ? figure.querySelector('[data-credit]') : null;
    var credit = link.getAttribute('data-lightbox-credit');
    if (credit === null) credit = creditEl ? (creditEl.textContent || '').trim() : '';
    return { caption: caption, credit: credit, alt: alt };
  }

  function itemFor(link) {
    var img = link.querySelector('img');
    var w = numAttr(link, 'data-lightbox-width');
    var h = numAttr(link, 'data-lightbox-height');
    var c = captionFor(link);
    return {
      href: link.href,
      thumb: img ? img.currentSrc || img.src : link.href,
      alt: c.alt,
      caption: c.caption,
      credit: c.credit,
      size: w && h ? { width: w, height: h } : null,
      trigger: link,
    };
  }

  // ------------------------------------------------------------------------------------------------------------
  // The DOM view: one native modal <dialog>, built on first use
  // ------------------------------------------------------------------------------------------------------------

  function domView(doc, onLoad, onClosed) {
    var dialog = doc.createElement('dialog');
    dialog.className = 'lw-lightbox';
    dialog.setAttribute('aria-label', LABELS.dialog);
    dialog.innerHTML =
      '<div class="lw-lightbox__stage"><img class="lw-lightbox__img" alt="" draggable="false">' +
      '<span class="lw-lightbox__spinner" role="status" hidden><span class="lw-lightbox__sr">' + esc(LABELS.loading) + '</span></span></div>' +
      '<div class="lw-lightbox__bar"><p class="lw-lightbox__caption"><span class="lw-lightbox__text"></span><small class="lw-lightbox__credit"></small></p>' +
      '<span class="lw-lightbox__count" aria-hidden="true"></span>' +
      '<button type="button" class="lw-lightbox__button" data-lightbox-action="prev" aria-label="' + esc(LABELS.previous) + '">' + icon(ICONS.prev) + '</button>' +
      '<button type="button" class="lw-lightbox__button" data-lightbox-action="next" aria-label="' + esc(LABELS.next) + '">' + icon(ICONS.next) + '</button>' +
      '<button type="button" class="lw-lightbox__button" data-lightbox-action="zoom" aria-pressed="false" aria-label="' + esc(LABELS.zoomIn) + '">' + icon(ICONS.zoom) + '</button>' +
      '<button type="button" class="lw-lightbox__button lw-lightbox__close" data-lightbox-action="close" aria-label="' + esc(LABELS.close) + '" autofocus>' + icon(ICONS.close) + '</button></div>' +
      '<p class="lw-lightbox__sr" aria-live="polite"></p>';
    doc.body.append(dialog);
    function q(s) { return dialog.querySelector(s); }
    var stage = q('.lw-lightbox__stage');
    var image = q('.lw-lightbox__img');
    var spinner = q('.lw-lightbox__spinner');
    var text = q('.lw-lightbox__text');
    var credit = q('.lw-lightbox__credit');
    var count = q('.lw-lightbox__count');
    var live = q('p.lw-lightbox__sr');
    function btn(a) { return q('[data-lightbox-action="' + a + '"]'); }
    var token = 0;
    var previousOverflow = '';
    dialog.addEventListener('close', function () {
      doc.documentElement.style.overflow = previousOverflow;
      image.removeAttribute('src');
      onClosed();
    });

    var view = {
      show: function () {
        previousOverflow = doc.documentElement.style.overflow;
        doc.documentElement.style.overflow = 'hidden';
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        btn('close').focus({ preventScroll: true });
      },
      hide: function () {
        if (dialog.open) dialog.close();
      },
      render: function (item, index, n) {
        var mine = ++token;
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
        var full = new Image();
        full.decoding = 'async';
        full.onload = function () {
          if (mine !== token) return;
          image.src = item.href;
          spinner.hidden = true;
          onLoad({ width: full.naturalWidth, height: full.naturalHeight });
        };
        full.onerror = function () {
          if (mine === token) spinner.hidden = true;
        };
        full.src = item.href;
      },
      transform: function (s, pan) {
        // a CSSOM property, which the Content-Security-Policy allows (unlike inline style attributes)
        image.style.transform = s === 1 && !pan.x && !pan.y ? '' : 'translate(' + pan.x + 'px, ' + pan.y + 'px) scale(' + s + ')';
        dialog.toggleAttribute('data-zoomed', s > 1);
      },
      announce: function (t) {
        live.textContent = t;
      },
      measure: function () {
        // layout sizes, which transforms (and their transitions) don't change
        return { fitted: { width: image.offsetWidth, height: image.offsetHeight }, viewport: { width: stage.clientWidth, height: stage.clientHeight } };
      },
      setZoomable: function (zoomable, zoomed) {
        var z = btn('zoom');
        z.hidden = !zoomable;
        z.setAttribute('aria-pressed', String(zoomed));
        z.setAttribute('aria-label', zoomed ? LABELS.zoomOut : LABELS.zoomIn);
      },
    };
    return { dialog: dialog, stage: stage, image: image, view: view };
  }

  /** Pointer, keyboard and button wiring for the DOM view. */
  function wire(b, c) {
    var dialog = b.dialog;
    var stage = b.stage;
    var image = b.image;
    var start = null;
    var last = null;
    var moved = false;
    var downOnBackdrop = false;
    var lastTap = null;
    var lastType = '';

    function centreOffset(e) {
      var r = image.getBoundingClientRect();
      var s = c.state().scale || 1;
      return { x: (e.clientX - (r.left + r.width / 2)) / s, y: (e.clientY - (r.top + r.height / 2)) / s };
    }

    dialog.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' || e.key === 'Esc') return; // the dialog's own cancel → close
      if (e.target.closest('button') && (e.key === 'Enter' || e.key === ' ')) return;
      if (c.key(e.key)) e.preventDefault();
    });
    dialog.addEventListener('click', function (e) {
      var t = e.target;
      var actionEl = t.closest('[data-lightbox-action]');
      if (actionEl) return c.act(actionEl.getAttribute('data-lightbox-action'));
      // the backdrop and the empty stage close; the image and the bar don't
      if (!moved && downOnBackdrop && (t === dialog || t === stage)) c.close();
    });
    dialog.addEventListener('dblclick', function (e) {
      // touch double taps are handled on pointerup (some browsers also send dblclick for them)
      if (e.target === image && lastType !== 'touch') c.act('zoom', centreOffset(e));
    });
    dialog.addEventListener('pointerdown', function (e) {
      downOnBackdrop = e.target === dialog || e.target === stage;
    });
    stage.addEventListener('pointerdown', function (e) {
      lastType = e.pointerType;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId, type: e.pointerType };
      last = { x: e.clientX, y: e.clientY };
      moved = false;
    });
    stage.addEventListener('pointermove', function (e) {
      if (!start || e.pointerId !== start.id || !last) return;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) {
        moved = true;
        // keep dragging when the pointer leaves the image
        if (c.state().zoomed && stage.setPointerCapture) stage.setPointerCapture(e.pointerId);
      }
      if (c.state().zoomed) {
        dialog.setAttribute('data-dragging', '');
        c.drag(e.clientX - last.x, e.clientY - last.y);
        e.preventDefault();
      }
      last = { x: e.clientX, y: e.clientY };
    });
    function end(e) {
      if (!start || e.pointerId !== start.id) return;
      var s = start;
      start = null;
      dialog.removeAttribute('data-dragging');
      if (e.type === 'pointercancel') return;
      var swipe = s.type === 'mouse' ? null : swipeAction(e.clientX - s.x, e.clientY - s.y, c.state().zoomed);
      if (swipe) {
        lastTap = null;
        return c.act(swipe);
      }
      if (s.type === 'touch' && !moved && e.target === image) {
        var tap = { t: e.timeStamp, x: e.clientX, y: e.clientY };
        if (isDoubleTap(lastTap, tap)) {
          lastTap = null;
          c.act('zoom', centreOffset(e));
        } else lastTap = tap;
      }
      // let the click that follows a drag not close the viewer
      if (moved) setTimeout(function () { moved = false; }, 0);
    }
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) dialog.setAttribute('data-reduced-motion', '');
  }

  // ------------------------------------------------------------------------------------------------------------
  // Start: one dialog, listeners on the document (links added later work too)
  // ------------------------------------------------------------------------------------------------------------

  function mount() {
    var doc = document;
    var built = null;
    var controller = null;
    function ensure() {
      if (!built) {
        built = domView(doc, function (n) { if (controller) controller.loaded(n); }, function () { if (controller) controller.closed(); });
        controller = createController(built.view);
        wire(built, controller);
      }
      return controller;
    }

    doc.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var link = e.target && e.target.closest ? e.target.closest(TRIGGER) : null;
      if (!link || !link.getAttribute('href') || link.hasAttribute('data-lightbox-off') || link.closest(OPT_OUT)) return;
      if (markedAs(link) === 'auto') evaluate(link);
      e.preventDefault();
      if (link.hasAttribute('data-lightbox-off')) return;
      var list = openList(link);
      var items = list.links.map(itemFor);
      items[list.index].trigger = link;
      ensure().open(items, list.index);
    });
    // Images load after the scan: check `auto` links again once their image has a natural size.
    doc.addEventListener('load', function (e) {
      var t = e.target;
      if (t instanceof HTMLImageElement && !t.closest('.lw-lightbox')) {
        var link = t.closest(TRIGGER);
        if (link) evaluate(link);
        else if (t.matches('img[data-lightbox], [data-lightbox-scope] img')) scan(t.parentElement || doc);
      }
    }, true);
    var resizeTimer = 0;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { scan(doc); }, 200);
    }, { passive: true });
    scan(doc);
    window.__loomworkLightbox = { scan: function () { scan(doc); } };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
