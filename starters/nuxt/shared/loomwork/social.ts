/**
 * Social links and sharing (spec 062): the site's profiles (footer and the `social_links` section) and the share
 * bar on posts and the other page kinds the editor chose.
 *
 * Framework-neutral and self-contained: the same file is in every starter's shared core (the ASP.NET Core starter
 * has a C# port). Rendering is an HTML string, so every framework inserts it the same way.
 *
 * - `socialLinks(input)` cleans `site.social` (or a section's own list): known networks, safe URLs, labels.
 * - `socialLinksHtml(links)` renders an icon-and-label list with `rel="me noopener"`.
 * - `resolveSharing(site.sharing)`, `shareEnabled(sharing, kind)` and `shareUrl(seo, site, path)` decide whether
 *   and what a page shares: always the canonical URL, never a preview or tunnel URL.
 * - `shareBarHtml(...)` renders the share links, built here on the server (no third-party scripts), plus "Copy
 *   link" and the device's share sheet, which stay hidden until `SHARE_SCRIPT` (served as `/lw-share.js`, external
 *   so CSP-safe) finds the browser supports them. Without JavaScript the links still work.
 * - The script reports a `share` event with the network through the site's analytics adapter (and its consent):
 *   `window.loomwork.track` or `window.loomworkTrack` when present, and always a `lw:share` DOM event.
 */
import { iconSvg } from './social-icons';
import { safeUrl } from './url';

export { ICONS, iconSvg, type IconDef } from './social-icons';

export type SocialNetwork =
  | 'instagram' | 'facebook' | 'x' | 'threads' | 'bluesky' | 'mastodon' | 'linkedin' | 'youtube' | 'tiktok' | 'pinterest'
  | 'github' | 'spotify' | 'soundcloud' | 'mixcloud' | 'twitch' | 'discord' | 'whatsapp' | 'email' | 'rss' | 'other';

export const SOCIAL_NETWORKS: readonly SocialNetwork[] = [
  'instagram', 'facebook', 'x', 'threads', 'bluesky', 'mastodon', 'linkedin', 'youtube', 'tiktok', 'pinterest',
  'github', 'spotify', 'soundcloud', 'mixcloud', 'twitch', 'discord', 'whatsapp', 'email', 'rss', 'other',
];

export type ShareNetwork = 'x' | 'linkedin' | 'facebook' | 'bluesky' | 'threads' | 'whatsapp' | 'reddit' | 'email';
export const SHARE_NETWORKS: readonly ShareNetwork[] = ['x', 'linkedin', 'facebook', 'bluesky', 'threads', 'whatsapp', 'reddit', 'email'];

export type ShareKind = 'posts' | 'pages' | 'items' | 'products';
export const SHARE_KINDS: readonly ShareKind[] = ['posts', 'pages', 'items', 'products'];

export const NETWORK_NAMES: Record<SocialNetwork | ShareNetwork, string> = {
  instagram: 'Instagram', facebook: 'Facebook', x: 'X', threads: 'Threads', bluesky: 'Bluesky', mastodon: 'Mastodon',
  linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', pinterest: 'Pinterest', github: 'GitHub',
  spotify: 'Spotify', soundcloud: 'SoundCloud', mixcloud: 'Mixcloud', twitch: 'Twitch', discord: 'Discord',
  whatsapp: 'WhatsApp', email: 'Email', rss: 'RSS feed', other: 'Website', reddit: 'Reddit',
};

export const MAX_SOCIAL = 12;
export const SHARE_SCRIPT_PATH = '/lw-share.js';

/** A profile as the site settings (or a section) deliver it. `platform` is the older section field name. */
export interface SocialProfileInput {
  network?: string | null;
  platform?: string | null;
  url?: string | null;
  label?: string | null;
  handle?: string | null;
  [key: string]: unknown;
}

/** A profile ready to render. */
export interface SocialLink {
  network: SocialNetwork;
  url: string;
  label: string;
  handle: string | null;
}

export interface SiteSharing {
  networks: ShareNetwork[];
  enabled_on: ShareKind[];
  via: string | null;
}

export const DEFAULT_SHARING: SiteSharing = {
  networks: ['x', 'linkedin', 'facebook', 'bluesky', 'email'],
  enabled_on: ['posts'],
  via: null,
};

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const isNetwork = (v: string): v is SocialNetwork => (SOCIAL_NETWORKS as readonly string[]).includes(v);

const HTTPS = /^https:\/\/[^\s"'<>`]+$/i;
const MAILTO = /^mailto:[^\s"'<>`@]+@[^\s"'<>`]+$/i;
const SITE_PATH = /^\/(?!\/)[^\s"'<>`]*$/;

/**
 * Clean a list of profiles: unknown networks become `other`, unsafe URLs are dropped (https only; mailto: for
 * email; site paths only with `allowPaths`, for a section's own list), labels default to the network's name.
 */
export function socialLinks(input: unknown, opts: { allowPaths?: boolean; max?: number } = {}): SocialLink[] {
  if (!Array.isArray(input)) return [];
  const out: SocialLink[] = [];
  for (const raw of input as SocialProfileInput[]) {
    if (!raw || typeof raw !== 'object') continue;
    const name = (text(raw.network) ?? text(raw.platform) ?? 'other').toLowerCase();
    const network: SocialNetwork = isNetwork(name) ? name : 'other';
    const rawUrl = text(raw.url);
    const url = rawUrl ? safeUrl(rawUrl) : null;
    if (!url) continue;
    const ok = network === 'email' ? MAILTO.test(url) : HTTPS.test(url) || (!!opts.allowPaths && SITE_PATH.test(url));
    if (!ok) continue;
    out.push({ network, url, label: text(raw.label) ?? NETWORK_NAMES[network], handle: text(raw.handle) });
    if (out.length >= (opts.max ?? MAX_SOCIAL)) break;
  }
  return out;
}

/**
 * The profiles as an icon-and-label list in a labelled `<nav>`. Profiles get `rel="me noopener"`; site paths (a
 * section's newsletter link, say) are ordinary links. Empty string when there is nothing to show.
 */
export function socialLinksHtml(links: SocialLink[], opts: { label?: string; className?: string } = {}): string {
  if (!links.length) return '';
  const items = links
    .map((l) => {
      const external = !l.url.startsWith('/');
      const rel = external ? ' rel="me noopener"' : '';
      const handle = l.handle && !l.label.includes(l.handle) ? `<span class="lw-social__handle">${escapeHtml(l.handle)}</span>` : '';
      return (
        `<li><a class="lw-social__link" href="${escapeHtml(l.url)}"${rel} data-lw-network="${l.network}">` +
        `${iconSvg(l.network)}<span class="lw-social__text"><span class="lw-social__label">${escapeHtml(l.label)}</span>${handle}</span></a></li>`
      );
    })
    .join('');
  const cls = ['lw-social', opts.className].filter(Boolean).join(' ');
  return `<nav class="${escapeHtml(cls)}" aria-label="${escapeHtml(opts.label ?? 'Social media')}"><ul class="lw-social__list" role="list">${items}</ul></nav>`;
}

/** The sharing options with defaults; unknown networks and kinds are dropped, `via` loses its "@". */
export function resolveSharing(input: unknown): SiteSharing {
  const s = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T[]): T[] =>
    Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === 'string' && (allowed as readonly string[]).includes(x)))] : [...fallback];
  const via = text(s.via)?.replace(/^@/, '') ?? null;
  return {
    networks: pick(s.networks, SHARE_NETWORKS, DEFAULT_SHARING.networks),
    enabled_on: pick(s.enabled_on, SHARE_KINDS, DEFAULT_SHARING.enabled_on),
    via: via && /^[A-Za-z0-9_]{1,15}$/.test(via) ? via : null,
  };
}

/** Does this page kind show the share bar? */
export function shareEnabled(sharing: SiteSharing, kind: ShareKind): boolean {
  return sharing.enabled_on.includes(kind);
}

/**
 * The URL to share: the page's canonical URL (absolute http(s)), else the site's `base_url` plus the path. Never
 * the address the page was requested on, so previews and tunnels are never shared. Null when neither is known.
 */
export function shareUrl(
  seo: { canonical?: string | null; url?: string | null } | null | undefined,
  site: { base_url?: string | null } | null | undefined,
  path: string
): string | null {
  for (const candidate of [seo?.canonical, seo?.url]) {
    if (typeof candidate === 'string' && /^https?:\/\/[^\s"'<>`]+$/i.test(candidate)) return candidate;
  }
  const base = text(site?.base_url);
  if (!base || !/^https?:\/\//i.test(base)) return null;
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${base.replace(/\/+$/, '')}${p === '/' ? '/' : p}`;
}

export interface ShareLink {
  network: ShareNetwork;
  /** The network's name ("LinkedIn"). */
  label: string;
  href: string;
}

const enc = encodeURIComponent;

/** Share links for the chosen networks, in order. */
export function shareLinks(opts: { url: string; title: string; via?: string | null; networks?: readonly ShareNetwork[] }): ShareLink[] {
  const { url, title } = opts;
  const via = opts.via ? `&via=${enc(opts.via)}` : '';
  const build: Record<ShareNetwork, () => string> = {
    x: () => `https://x.com/intent/post?url=${enc(url)}&text=${enc(title)}${via}`,
    linkedin: () => `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`,
    facebook: () => `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    bluesky: () => `https://bsky.app/intent/compose?text=${enc(`${title} ${url}`)}`,
    threads: () => `https://www.threads.net/intent/post?text=${enc(`${title} ${url}`)}`,
    whatsapp: () => `https://wa.me/?text=${enc(`${title} ${url}`)}`,
    reddit: () => `https://www.reddit.com/submit?url=${enc(url)}&title=${enc(title)}`,
    email: () => `mailto:?subject=${enc(title)}&body=${enc(`${title}\n\n${url}`)}`,
  };
  return (opts.networks ?? DEFAULT_SHARING.networks)
    .filter((n): n is ShareNetwork => n in build)
    .map((network) => ({ network, label: NETWORK_NAMES[network], href: build[network]() }));
}

/**
 * The share bar: "Share", a link per network (new tab, except email), and "Copy link" plus the device's share
 * sheet, hidden until /lw-share.js shows the ones the browser supports. A polite status line says "Link copied".
 */
export function shareBarHtml(opts: { url: string; title: string; via?: string | null; networks?: readonly ShareNetwork[]; heading?: string; id?: string }): string {
  const id = opts.id ?? 'lw-share-title';
  const links = shareLinks(opts)
    .map((l) => {
      const email = l.network === 'email';
      const name = email ? 'Share by email' : `Share on ${l.label} (opens in a new tab)`;
      const target = email ? '' : ' target="_blank" rel="noopener noreferrer"';
      return (
        `<li><a class="lw-share__link" href="${escapeHtml(l.href)}"${target} aria-label="${escapeHtml(name)}" data-lw-share-network="${l.network}">` +
        `${iconSvg(l.network === 'email' ? 'email' : l.network)}<span class="lw-share__label">${escapeHtml(l.label)}</span></a></li>`
      );
    })
    .join('');
  const copy =
    `<li data-lw-share-copy-item hidden><button type="button" class="lw-share__link" data-lw-share-copy>` +
    `${iconSvg('copy')}<span class="lw-share__label">Copy link</span></button></li>`;
  const native =
    `<li data-lw-share-native-item hidden><button type="button" class="lw-share__link" data-lw-share-native>` +
    `${iconSvg('share')}<span class="lw-share__label">More options</span></button></li>`;
  return (
    `<section class="lw-share" aria-labelledby="${escapeHtml(id)}" data-lw-share data-url="${escapeHtml(opts.url)}" data-title="${escapeHtml(opts.title)}">` +
    `<h2 class="lw-share__title" id="${escapeHtml(id)}">${escapeHtml(opts.heading ?? 'Share')}</h2>` +
    `<ul class="lw-share__list" role="list">${links}${copy}${native}</ul>` +
    `<p class="lw-share__status" role="status" aria-live="polite" data-lw-share-status></p>` +
    `</section>`
  );
}

/**
 * The share bar's browser script, served as /lw-share.js and loaded with `defer`. It shows "Copy link" where the
 * clipboard is available and "More options" where `navigator.share` is, also for bars added later (client-side
 * navigation), and reports `share` events. Idempotent: loading it twice does nothing more.
 */
export const SHARE_SCRIPT = `(function () {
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
`;
