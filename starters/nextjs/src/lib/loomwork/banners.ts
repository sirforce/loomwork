/**
 * Notification banners (spec 061): which banners a page shows, their markup, and the small browser script that
 * remembers dismissed and collapsed banners.
 *
 * Framework-neutral and self-contained: the same file is in every starter's shared core (the ASP.NET Core
 * starter has a C# port). Rendering is an HTML string, so every framework inserts it the same way and the browser
 * script can change it without upsetting hydration.
 *
 * - `activeBanners(banners, { path, locale, now })` picks the banners for a page: inside their window, in scope
 *   for the path, in the locale, with localized text.
 * - `bannersHtml(banners)` renders them (server-side, visible by default; the buttons show only with JavaScript).
 * - `BANNER_SCRIPT` is served as `/lw-banners.js` and loaded in `<head>` (external, so CSP-safe): it marks the
 *   page as scripted, hides dismissed banners and collapses collapsed ones before they are painted (a mutation
 *   observer sees them as the parser adds them), and handles the buttons. State is kept in `localStorage`
 *   under the banner's id and `updated_at`, so an edited banner shows again. No cookies.
 */
import { safeUrl } from './urls';

export type BannerTone = 'info' | 'success' | 'warning' | 'critical';
export const BANNER_TONES: readonly BannerTone[] = ['info', 'success', 'warning', 'critical'];

export interface BannerLink {
  label: string;
  url: string;
}

export interface BannerText {
  message?: string;
  title?: string | null;
  link?: BannerLink | null;
}

/** A banner as the site settings deliver it (`SiteBanner` in `@loomwork-cms/client`). */
export interface BannerInput {
  id: string;
  message: string;
  title?: string | null;
  link?: BannerLink | null;
  tone?: BannerTone | string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  scope?: 'site' | 'pages' | string | null;
  paths?: string[] | null;
  exclude_paths?: string[] | null;
  dismissible?: boolean | null;
  collapsible?: boolean | null;
  locales?: string[] | null;
  translations?: Record<string, BannerText> | null;
  updated_at?: string | null;
  [key: string]: unknown;
}

/** A banner ready to render: text resolved for the locale. */
export interface Banner {
  id: string;
  /** `id@updated_at`: what a visitor's dismissal or collapse is remembered by. */
  key: string;
  tone: BannerTone;
  title: string | null;
  message: string;
  link: BannerLink | null;
  dismissible: boolean;
  collapsible: boolean;
}

export interface BannerContext {
  /** The page path without its locale prefix, e.g. `/blog/roasting`. */
  path: string;
  locale?: string | null;
  now?: Date | number;
}

export const MAX_BANNERS = 10;
export const BANNER_SCRIPT_PATH = '/lw-banners.js';
export const BANNER_STORAGE_PREFIX = 'lw-banner:';

const time = (v: unknown): number | null => {
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

/** A site path or an http(s) URL; anything else (javascript:, data:, protocol-relative, backslash) is refused. */
export const isSafeBannerUrl = (url: unknown): url is string => {
  const u = safeUrl(url);
  return !!u && (u.startsWith('/') || /^https?:\/\//i.test(u));
};

/** `/shop/` → `/shop`; query and hash dropped; `/` stays `/`. */
export function normalizeBannerPath(path: string): string {
  const p = String(path || '/').split(/[?#]/)[0] || '/';
  const withSlash = p.startsWith('/') ? p : `/${p}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') || '/' : withSlash;
}

/** Does a path rule match? Exact (`/shop`, trailing slash ignored) or a prefix (`/blog/*` matches `/blog` and below). */
export function bannerPathMatches(rule: string, path: string): boolean {
  const p = normalizeBannerPath(path);
  if (rule.endsWith('/*')) {
    const base = normalizeBannerPath(rule.slice(0, -2) || '/');
    return base === '/' || p === base || p.startsWith(`${base}/`);
  }
  return normalizeBannerPath(rule) === p;
}

/** Is the window open at `now`? Starts inclusive, ends exclusive, either open-ended. */
export function bannerIsLive(b: Pick<BannerInput, 'starts_at' | 'ends_at'>, now: Date | number = Date.now()): boolean {
  const t = typeof now === 'number' ? now : now.getTime();
  const start = time(b.starts_at);
  const end = time(b.ends_at);
  return (start === null || start <= t) && (end === null || t < end);
}

const localeMatches = (locales: string[] | null | undefined, locale: string | null | undefined) => {
  if (!Array.isArray(locales) || locales.length === 0 || !locale) return true;
  const l = locale.toLowerCase();
  return locales.some((x) => {
    const y = String(x).toLowerCase();
    return y === l || l.startsWith(`${y}-`) || y.startsWith(`${l}-`);
  });
};

const translationFor = (b: BannerInput, locale: string | null | undefined): BannerText => {
  if (!locale || !b.translations || typeof b.translations !== 'object') return {};
  const all = b.translations as Record<string, BannerText>;
  return all[locale] ?? all[locale.toLowerCase()] ?? all[locale.split('-')[0]!] ?? {};
};

const toneOf = (t: unknown): BannerTone => (BANNER_TONES.includes(t as BannerTone) ? (t as BannerTone) : 'info');
const cleanLink = (l: unknown): BannerLink | null => {
  const link = l as BannerLink | null | undefined;
  return link && typeof link.label === 'string' && link.label.trim() && isSafeBannerUrl(link.url) ? { label: link.label.trim(), url: link.url } : null;
};

/**
 * The banners a page shows, in order: inside their window at `now`, in scope for `path` (site-wide minus
 * `exclude_paths`, or only `paths`), and in `locale`, with that locale's text. Anything malformed is skipped.
 */
export function activeBanners(banners: unknown, ctx: BannerContext): Banner[] {
  if (!Array.isArray(banners)) return [];
  const now = ctx.now ?? Date.now();
  const out: Banner[] = [];
  for (const raw of banners as BannerInput[]) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) continue;
    if (!bannerIsLive(raw, now)) continue;
    if (!localeMatches(raw.locales, ctx.locale)) continue;
    const paths = Array.isArray(raw.paths) ? raw.paths.filter((p) => typeof p === 'string') : [];
    const excluded = Array.isArray(raw.exclude_paths) ? raw.exclude_paths.filter((p) => typeof p === 'string') : [];
    if (raw.scope === 'pages' ? !paths.some((r) => bannerPathMatches(r, ctx.path)) : excluded.some((r) => bannerPathMatches(r, ctx.path))) continue;
    const tr = translationFor(raw, ctx.locale);
    const message = String(tr.message ?? raw.message ?? '').trim();
    if (!message) continue;
    const title = String((tr.title !== undefined ? tr.title : raw.title) ?? '').trim() || null;
    out.push({
      id: raw.id,
      key: `${raw.id}@${raw.updated_at ?? ''}`,
      tone: toneOf(raw.tone),
      title,
      message,
      link: cleanLink(tr.link !== undefined ? tr.link : raw.link),
      dismissible: raw.dismissible === true,
      collapsible: raw.collapsible === true,
    });
    if (out.length >= MAX_BANNERS) break;
  }
  return out;
}

/**
 * How long a cached copy of the site settings may live: `ttlMs`, cut short at `banners_next_change_at` so a
 * scheduled banner starts and ends on time (at least `floorMs`, so a past time doesn't disable the cache).
 */
export function bannerCacheTtl(site: unknown, ttlMs: number, now: number = Date.now(), floorMs = 1_000): number {
  const next = time((site as { banners_next_change_at?: unknown } | null)?.banners_next_change_at);
  if (next === null) return ttlMs;
  return Math.max(floorMs, Math.min(ttlMs, next - now));
}

/** Has the next banner change passed since these site settings were fetched? Then they need fetching again. */
export function bannersOutdated(site: unknown, now: number = Date.now()): boolean {
  const next = time((site as { banners_next_change_at?: unknown } | null)?.banners_next_change_at);
  return next !== null && next <= now;
}

// --- markup -------------------------------------------------------------------------------------------------

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);

/** The message as HTML: text escaped, `**bold**` and `[text](url)` (site paths and https only) turned into tags. */
export function bannerMessageHtml(message: string): string {
  let html = esc(message);
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (whole, label: string, url: string) => {
    const raw = url.replace(/&amp;/g, '&');
    return isSafeBannerUrl(raw) ? `<a href="${esc(raw)}">${label}</a>` : label;
  });
  return html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

/** The message as plain text (Markdown marks removed). */
export const bannerPlainText = (message: string) =>
  String(message).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim();

/** The slim bar's label: the title, or the message's first words. */
export function bannerCollapsedLabel(b: Pick<Banner, 'title' | 'message'>, words = 8): string {
  if (b.title) return b.title;
  const all = bannerPlainText(b.message).split(' ');
  return all.length > words ? `${all.slice(0, words).join(' ')}…` : all.join(' ');
}

const TONE_NAMES: Record<BannerTone, string> = { info: 'Notice', success: 'Notice', warning: 'Warning', critical: 'Important notice' };

/** The region's accessible name: "Warning: Scheduled maintenance". */
export const bannerLabel = (b: Pick<Banner, 'tone' | 'title'>) => (b.title ? `${TONE_NAMES[b.tone]}: ${b.title}` : TONE_NAMES[b.tone]);

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const ICONS: Record<BannerTone | 'close' | 'chevron', string> = {
  info: svg('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>'),
  success: svg('<circle cx="12" cy="12" r="10"/><path d="m8 12 3 3 5-6"/>'),
  warning: svg('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
  critical: svg('<path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z"/><path d="M12 8v4M12 16h.01"/>'),
  close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  chevron: svg('<path d="m6 15 6-6 6 6"/>'),
};

/** One banner's markup. `index` makes the element ids unique on the page. */
export function bannerHtml(b: Banner, index = 0): string {
  const id = `lw-banner-${index}`;
  const name = b.title ?? bannerCollapsedLabel(b, 6);
  const attrs = [
    `class="lw-banner lw-banner--${b.tone}"`,
    'role="region"',
    `aria-label="${esc(bannerLabel(b))}"`,
    `data-lw-banner-key="${esc(b.key)}"`,
    `data-lw-banner-id="${esc(b.id)}"`,
    `data-lw-banner-tone="${b.tone}"`,
    b.dismissible ? 'data-lw-banner-dismissible=""' : '',
    b.collapsible ? 'data-lw-banner-collapsible=""' : '',
  ].filter(Boolean);
  const title = b.title ? `<strong class="lw-banner__title">${esc(b.title)}</strong> ` : '';
  const cta = b.link ? `<a class="lw-banner__cta" href="${esc(b.link.url)}">${esc(b.link.label)}</a>` : '';
  // role="alert" only for critical notices, on the text rather than the region
  const textRole = b.tone === 'critical' ? ' role="alert"' : '';
  const toggle = b.collapsible
    ? `<button type="button" class="lw-banner__btn lw-banner__toggle" data-lw-banner-toggle="" aria-expanded="true" aria-controls="${id}-body" aria-label="${esc(`Collapse: ${name}`)}" data-label-collapse="${esc(`Collapse: ${name}`)}" data-label-expand="${esc(`Expand: ${name}`)}">${ICONS.chevron}</button>`
    : '';
  const dismiss = b.dismissible
    ? `<button type="button" class="lw-banner__btn lw-banner__dismiss" data-lw-banner-dismiss="" aria-label="${esc(`Dismiss: ${name}`)}">${ICONS.close}</button>`
    : '';
  return (
    `<section ${attrs.join(' ')}><div class="lw-banner__inner">` +
    `<span class="lw-banner__icon">${ICONS[b.tone]}</span>` +
    `<div class="lw-banner__body" id="${id}-body"><p class="lw-banner__text"${textRole}>${title}${bannerMessageHtml(b.message)}</p>${cta}</div>` +
    (b.collapsible ? `<p class="lw-banner__collapsed">${esc(bannerCollapsedLabel(b))}</p>` : '') +
    (toggle || dismiss ? `<div class="lw-banner__actions">${toggle}${dismiss}</div>` : '') +
    `</div></section>`
  );
}

/** The inner HTML of the banner stack (empty when there are none). Insert it into `bannersContainerAttrs()`. */
export function bannersHtml(banners: Banner[]): string {
  return banners.map((b, i) => bannerHtml(b, i)).join('');
}

/** Attributes for the element that holds the stack (focus lands on it after a dismiss). */
export const BANNERS_CONTAINER_ATTRS = { class: 'lw-banners', 'data-lw-banners': '', tabindex: '-1' } as const;

/** The whole stack as one HTML string (servers that render strings). */
export function bannersBlockHtml(banners: Banner[]): string {
  if (!banners.length) return '';
  return `<div class="lw-banners" data-lw-banners="" tabindex="-1">${bannersHtml(banners)}</div>`;
}

// --- browser script -------------------------------------------------------------------------------------------

/**
 * The browser side, served as `/lw-banners.js` and loaded with a plain `<script src>` in `<head>` (not async or
 * deferred, so it runs before the body is painted). Plain ES2017, no dependencies, about 2 KB.
 */
export const BANNER_SCRIPT = `/* Loomwork notification banners (spec 061): dismiss and collapse, remembered in localStorage. */
(function () {
  var d = document, root = d.documentElement, P = '${BANNER_STORAGE_PREFIX}';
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
`;
