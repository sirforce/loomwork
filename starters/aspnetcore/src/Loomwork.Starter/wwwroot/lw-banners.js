/* Loomwork notification banners (spec 061): dismiss and collapse, remembered in localStorage. */
(function () {
  var d = document, root = d.documentElement, P = 'lw-banner:';
  if (root.hasAttribute('data-lw-banners-js')) return;
  root.setAttribute('data-lw-banners-js', '');
  function store() { try { return window.localStorage || null; } catch (e) { return null; } }
  function read(key) { var s = store(); try { return s ? s.getItem(P + key) : null; } catch (e) { return null; } }
  function write(el, state) {
    var s = store(); if (!s) return;
    var key = el.getAttribute('data-lw-banner-key'), id = el.getAttribute('data-lw-banner-id');
    try {
      for (var i = s.length - 1; i >= 0; i--) { var k = s.key(i); if (k && k.indexOf(P + id + '@') === 0 && k !== P + key) s.removeItem(k); }
      if (state) s.setItem(P + key, state); else s.removeItem(P + key);
    } catch (e) {}
  }
  function show(el, state) {
    if (state === 'dismissed') { el.setAttribute('hidden', ''); return; }
    var collapsed = state === 'collapsed';
    if (collapsed) el.setAttribute('data-lw-banner-state', 'collapsed'); else el.removeAttribute('data-lw-banner-state');
    var t = el.querySelector('[data-lw-banner-toggle]');
    if (t) {
      t.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      var label = t.getAttribute(collapsed ? 'data-label-expand' : 'data-label-collapse');
      if (label) t.setAttribute('aria-label', label);
    }
  }
  function apply(el) {
    if (el.hasAttribute('data-lw-banner-ready')) return;
    el.setAttribute('data-lw-banner-ready', '');
    var state = read(el.getAttribute('data-lw-banner-key'));
    if (state === 'dismissed' && el.hasAttribute('data-lw-banner-dismissible')) show(el, 'dismissed');
    else if (state === 'collapsed' && el.hasAttribute('data-lw-banner-collapsible')) show(el, 'collapsed');
  }
  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.hasAttribute('data-lw-banner-key')) apply(node);
    var list = node.querySelectorAll('[data-lw-banner-key]');
    for (var i = 0; i < list.length; i++) apply(list[i]);
  }
  if (window.MutationObserver) {
    new MutationObserver(function (records) {
      for (var i = 0; i < records.length; i++) { var added = records[i].addedNodes; for (var j = 0; j < added.length; j++) scan(added[j]); }
    }).observe(root, { childList: true, subtree: true });
  }
  d.addEventListener('DOMContentLoaded', function () { scan(d.body); });
  d.addEventListener('click', function (e) {
    var t = e.target, btn = t && t.closest ? t.closest('[data-lw-banner-toggle],[data-lw-banner-dismiss]') : null;
    var el = btn ? btn.closest('[data-lw-banner-key]') : null;
    if (!el) return;
    if (btn.hasAttribute('data-lw-banner-dismiss')) {
      show(el, 'dismissed'); write(el, 'dismissed');
      var box = el.closest('[data-lw-banners]'); if (box && box.focus) box.focus();
    } else {
      var next = el.getAttribute('data-lw-banner-state') === 'collapsed' ? '' : 'collapsed';
      show(el, next); write(el, next);
    }
  });
})();
