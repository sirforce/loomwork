(function () {
  if (window.__lwShare) return;
  window.__lwShare = true;
  var canCopy = !!(navigator.clipboard && navigator.clipboard.writeText);
  var canShare = typeof navigator.share === 'function';
  function reveal(root) {
    var bars = (root || document).querySelectorAll ? (root || document).querySelectorAll('[data-lw-share]') : [];
    for (var i = 0; i < bars.length; i++) {
      var copy = bars[i].querySelector('[data-lw-share-copy-item]');
      var nat = bars[i].querySelector('[data-lw-share-native-item]');
      if (copy && canCopy) copy.hidden = false;
      if (nat && canShare) nat.hidden = false;
    }
  }
  function report(network, bar) {
    var detail = { network: network, url: bar ? bar.getAttribute('data-url') : null };
    try { window.dispatchEvent(new CustomEvent('lw:share', { detail: detail })); } catch (e) {}
    try {
      if (window.loomwork && typeof window.loomwork.track === 'function') window.loomwork.track('share', detail);
      else if (typeof window.loomworkTrack === 'function') window.loomworkTrack('share', detail);
    } catch (e) {}
  }
  function say(bar, message) {
    var status = bar.querySelector('[data-lw-share-status]');
    if (!status) return;
    status.textContent = message;
    clearTimeout(status.__lwTimer);
    status.__lwTimer = setTimeout(function () { status.textContent = ''; }, 4000);
  }
  document.addEventListener('click', function (event) {
    var el = event.target && event.target.closest ? event.target.closest('[data-lw-share-network],[data-lw-share-copy],[data-lw-share-native]') : null;
    if (!el) return;
    var bar = el.closest('[data-lw-share]');
    if (!bar) return;
    var url = bar.getAttribute('data-url');
    var title = bar.getAttribute('data-title') || document.title;
    if (el.hasAttribute('data-lw-share-network')) return report(el.getAttribute('data-lw-share-network'), bar);
    if (el.hasAttribute('data-lw-share-copy')) {
      navigator.clipboard.writeText(url).then(function () { say(bar, 'Link copied'); report('copy', bar); }, function () { say(bar, 'Could not copy the link'); });
      return;
    }
    navigator.share({ title: title, url: url }).then(function () { report('native', bar); }, function () {});
  });
  function start() {
    reveal(document);
    if (typeof MutationObserver === 'function') {
      new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          for (var j = 0; j < records[i].addedNodes.length; j++) {
            var node = records[i].addedNodes[j];
            if (node.nodeType !== 1) continue;
            if (node.hasAttribute && node.hasAttribute('data-lw-share')) reveal(node.parentNode);
            else reveal(node);
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
