/**
 * Settings → Banners (spec 061): the `settings.site.banners` shape, status, ids, validation that mirrors the
 * API (`api/src/modules/seo/seo.schemas.ts`, `bannerSchema`), path matching and message rendering that mirror
 * the starters (`starters/nextjs/src/lib/loomwork/banners.ts`), and saving into the site settings.
 */
import { isValidTimeZone } from './time';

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

export interface SiteBanner {
  id: string;
  message: string;
  title?: string | null;
  link?: BannerLink | null;
  tone: BannerTone;
  starts_at?: string | null;
  ends_at?: string | null;
  timezone?: string | null;
  scope: 'site' | 'pages';
  paths?: string[];
  exclude_paths?: string[];
  dismissible?: boolean;
  collapsible?: boolean;
  locales?: string[] | null;
  translations?: Record<string, BannerText> | null;
  /** Set by the API on save; sent back unchanged so an untouched banner keeps it. */
  updated_at?: string;
}

export const MAX_BANNERS = 10;
export const MESSAGE_MAX = 300;
export const TITLE_MAX = 80;
export const LINK_LABEL_MAX = 80;
export const PATHS_MAX = 50;

// --- status ---------------------------------------------------------------------------------------------------

/**
 * `draft` is spec 061's "no window yet": neither a start nor an end. The API treats such a banner as always
 * active, so it IS on the site; the chip says "No dates" rather than "Draft" so nobody mistakes it for hidden.
 */
export type BannerStatus = 'live' | 'scheduled' | 'ended' | 'draft';

export const STATUS_INFO: Record<BannerStatus, { label: string; description: string }> = {
  live: { label: 'Live', description: 'Showing on the site now' },
  scheduled: { label: 'Scheduled', description: 'Starts later; not on the site yet' },
  ended: { label: 'Ended', description: 'Its end has passed; no longer on the site' },
  draft: { label: 'No dates', description: 'No start or end set, so it shows on the site until you add an end or delete it' },
};

const time = (v: string | null | undefined): number | null => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
};

export function bannerStatus(b: Pick<SiteBanner, 'starts_at' | 'ends_at'>, now: Date = new Date()): BannerStatus {
  const start = time(b.starts_at);
  const end = time(b.ends_at);
  const t = now.getTime();
  if (start === null && end === null) return 'draft';
  if (end !== null && t >= end) return 'ended';
  if (start !== null && t < start) return 'scheduled';
  return 'live';
}

// --- ids ------------------------------------------------------------------------------------------------------

export const ID_PATTERN = /^[a-z0-9-]{1,64}$/;

export function slugifyBannerId(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/, '');
}

export function uniqueBannerId(base: string, taken: readonly string[]): string {
  const root = base || 'banner';
  if (!taken.includes(root)) return root;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const id = `${root.slice(0, 64 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!taken.includes(id)) return id;
  }
}

export function newBanner(taken: readonly string[]): SiteBanner {
  return {
    id: uniqueBannerId('banner', taken),
    message: '',
    title: null,
    link: null,
    tone: 'info',
    starts_at: null,
    ends_at: null,
    timezone: null,
    scope: 'site',
    paths: [],
    exclude_paths: [],
    dismissible: true,
    collapsible: false,
    locales: null,
  };
}

export function duplicateBanner(b: SiteBanner, taken: readonly string[]): SiteBanner {
  const { updated_at: _dropped, ...rest } = b;
  return { ...structuredCloneSafe(rest), id: uniqueBannerId(slugifyBannerId(`${b.id}-copy`), taken) };
}

const structuredCloneSafe = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function moveBanner<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list as T[];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

// --- validation -----------------------------------------------------------------------------------------------

const SAFE_URL = /^(\/(?!\/)|https:\/\/)[^\s]*$/;
const PATH_RULE = /^\/[^\s*]*(\/\*)?$/;

/** A site path or an https URL (no protocol-relative, http, javascript: or data: links). */
export const isSafeBannerUrl = (url: string) => url.length <= 2048 && SAFE_URL.test(url);
export const isPathRule = (path: string) => path.length <= 255 && PATH_RULE.test(path);

const linksSafe = (message: string) => [...message.matchAll(/\]\(([^)]*)\)/g)].every((m) => isSafeBannerUrl(m[1]));

function messageError(message: string | undefined): string | null {
  const m = (message ?? '').trim();
  if (!m) return 'Write a message';
  if (m.length > MESSAGE_MAX) return `At most ${MESSAGE_MAX} characters (${m.length} now)`;
  if (!linksSafe(m)) return 'Links must be site paths or https URLs';
  return null;
}

function linkErrors(link: BannerLink | null | undefined, prefix: string, errors: Record<string, string>) {
  if (!link || (!link.label.trim() && !link.url.trim())) return;
  if (!link.label.trim()) errors[`${prefix}.label`] = 'Add the link text';
  else if (link.label.trim().length > LINK_LABEL_MAX) errors[`${prefix}.label`] = `At most ${LINK_LABEL_MAX} characters`;
  if (!isSafeBannerUrl(link.url.trim())) errors[`${prefix}.url`] = 'A site path starting with / or an https:// URL';
}

function pathErrors(paths: readonly string[], key: string, errors: Record<string, string>) {
  if (paths.length > PATHS_MAX) {
    errors[key] = `At most ${PATHS_MAX} paths`;
    return;
  }
  const bad = paths.find((p) => !isPathRule(p));
  if (bad !== undefined) errors[key] = `"${bad}": a path starting with /, optionally ending in /* for a prefix`;
}

/** Field errors keyed by field ("message", "link.url", "translations.fr.title"); empty when the API would accept it. */
export function validateBanner(b: SiteBanner, otherIds: readonly string[]): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!ID_PATTERN.test(b.id)) errors.id = 'Lowercase letters, numbers and hyphens, up to 64';
  else if (otherIds.includes(b.id)) errors.id = 'Another banner already uses this id';
  const msg = messageError(b.message);
  if (msg) errors.message = msg;
  if ((b.title ?? '').trim().length > TITLE_MAX) errors.title = `At most ${TITLE_MAX} characters`;
  linkErrors(b.link, 'link', errors);
  const start = time(b.starts_at);
  const end = time(b.ends_at);
  if (b.starts_at && start === null) errors.starts_at = 'Not a valid date and time';
  if (b.ends_at && end === null) errors.ends_at = 'Not a valid date and time';
  if (start !== null && end !== null && end <= start) errors.ends_at = 'The end must be after the start';
  if (b.timezone && !isValidTimeZone(b.timezone)) errors.timezone = 'An IANA time zone, e.g. Europe/London';
  const paths = b.paths ?? [];
  if (b.scope === 'pages') {
    if (!paths.length) errors.paths = 'A page banner needs at least one path';
    else pathErrors(paths, 'paths', errors);
  } else {
    pathErrors(b.exclude_paths ?? [], 'exclude_paths', errors);
  }
  for (const [locale, text] of Object.entries(b.translations ?? {})) {
    if (text.message !== undefined && text.message.trim()) {
      const m = messageError(text.message);
      if (m) errors[`translations.${locale}.message`] = m;
    }
    if ((text.title ?? '').trim().length > TITLE_MAX) errors[`translations.${locale}.title`] = `At most ${TITLE_MAX} characters`;
    linkErrors(text.link, `translations.${locale}.link`, errors);
  }
  return errors;
}

/** Errors by banner index (only banners with errors). */
export function validateBanners(list: readonly SiteBanner[]): Record<number, Record<string, string>> {
  const out: Record<number, Record<string, string>> = {};
  list.forEach((b, i) => {
    const errors = validateBanner(b, list.slice(0, i).map((x) => x.id));
    if (Object.keys(errors).length) out[i] = errors;
  });
  return out;
}

// --- saving ---------------------------------------------------------------------------------------------------

const cleanLink = (link: BannerLink | null | undefined): BannerLink | null =>
  link && (link.label.trim() || link.url.trim()) ? { label: link.label.trim(), url: link.url.trim() } : null;

function cleanTranslations(t: SiteBanner['translations']): Record<string, BannerText> | null {
  if (!t) return null;
  const out: Record<string, BannerText> = {};
  for (const [locale, text] of Object.entries(t)) {
    const entry: BannerText = {};
    if (text.message?.trim()) entry.message = text.message.trim();
    if (text.title?.trim()) entry.title = text.title.trim();
    const link = cleanLink(text.link);
    if (link) entry.link = link;
    if (Object.keys(entry).length) out[locale] = entry;
  }
  return Object.keys(out).length ? out : null;
}

/** The banner as sent to the API: empty optionals as null, only the paths its scope uses, updated_at kept. */
export function cleanBanner(b: SiteBanner): SiteBanner {
  const out: SiteBanner = {
    id: b.id.trim(),
    message: b.message.trim(),
    title: b.title?.trim() ? b.title.trim() : null,
    link: cleanLink(b.link),
    tone: b.tone,
    starts_at: b.starts_at || null,
    ends_at: b.ends_at || null,
    timezone: b.timezone || null,
    scope: b.scope,
    paths: b.scope === 'pages' ? [...(b.paths ?? [])] : [],
    exclude_paths: b.scope === 'site' ? [...(b.exclude_paths ?? [])] : [],
    dismissible: b.dismissible === true,
    collapsible: b.collapsible === true,
    locales: b.locales && b.locales.length ? [...b.locales] : null,
    translations: cleanTranslations(b.translations),
  };
  if (b.updated_at) out.updated_at = b.updated_at;
  return out;
}

/** The site settings to PUT: the current object with only `banners` replaced. */
export function mergeBannersIntoSite<T extends Record<string, unknown>>(site: T, banners: readonly SiteBanner[]): T & { banners: SiteBanner[] } {
  return { ...site, banners: banners.map(cleanBanner) };
}

/** Turn an API error body (422 `details.errors`, keyed `banners` or e.g. `banners.0.id`) into messages. */
export function bannerErrorsFromResponse(body: unknown): string[] {
  const out: string[] = [];
  const b = (body ?? {}) as { details?: Record<string, unknown>; message?: string; error?: string };
  const details = (b.details ?? {}) as Record<string, unknown>;
  const errors = (details.errors && typeof details.errors === 'object' ? details.errors : details) as Record<string, unknown>;
  for (const [key, value] of Object.entries(errors)) {
    const message = ([] as unknown[]).concat(value).map(String).join(', ');
    const m = /^banners\.(\d+)\.?(.*)$/.exec(key);
    if (key === 'banners') out.push(message);
    else if (m) out.push(`Banner ${Number(m[1]) + 1}${m[2] ? ` ${m[2]}` : ''}: ${message}`);
    else out.push(`${key}: ${message}`);
  }
  if (!out.length) {
    const fallback = b.message ?? b.error;
    if (fallback) out.push(fallback);
  }
  return out;
}

// --- paths ----------------------------------------------------------------------------------------------------

/** `/shop/` → `/shop`; query and hash dropped; `/` stays `/`. */
export function normalizeBannerPath(path: string): string {
  const p = String(path || '/').split(/[?#]/)[0] || '/';
  const withSlash = p.startsWith('/') ? p : `/${p}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') || '/' : withSlash;
}

/** Exact (`/shop`, trailing slash ignored) or a prefix (`/blog/*` matches `/blog` and below), as the starters. */
export function bannerPathMatches(rule: string, path: string): boolean {
  const p = normalizeBannerPath(path);
  if (rule.endsWith('/*')) {
    const base = normalizeBannerPath(rule.slice(0, -2) || '/');
    return base === '/' || p === base || p.startsWith(`${base}/`);
  }
  return normalizeBannerPath(rule) === p;
}

/** Rules that match none of the known pages; none when no pages are known (no false alarms). */
export function pathsWithoutMatch(rules: readonly string[], known: readonly string[]): string[] {
  if (!known.length) return [];
  return rules.filter((r) => isPathRule(r) && !known.some((k) => bannerPathMatches(r, k)));
}

// --- message --------------------------------------------------------------------------------------------------

export type MessagePart = { type: 'text'; text: string } | { type: 'bold'; text: string } | { type: 'link'; text: string; url: string };

function boldParts(text: string): MessagePart[] {
  const out: MessagePart[] = [];
  let last = 0;
  for (const m of text.matchAll(/\*\*([^*]+)\*\*/g)) {
    if (m.index! > last) out.push({ type: 'text', text: text.slice(last, m.index) });
    out.push({ type: 'bold', text: m[1] });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
  return out;
}

/**
 * The message as parts to render as React elements (so everything else stays text): `**bold**` and
 * `[text](url)` with a site path or https URL; an unsafe link keeps only its text.
 */
export function messageParts(message: string): MessagePart[] {
  const out: MessagePart[] = [];
  let last = 0;
  for (const m of message.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    if (m.index! > last) out.push(...boldParts(message.slice(last, m.index)));
    const label = m[1].replace(/\*\*([^*]+)\*\*/g, '$1');
    out.push(isSafeBannerUrl(m[2]) ? { type: 'link', text: label, url: m[2] } : { type: 'text', text: label });
    last = m.index! + m[0].length;
  }
  if (last < message.length) out.push(...boldParts(message.slice(last)));
  return out;
}

export const plainText = (message: string) =>
  String(message).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\s+/g, ' ').trim();

/** The slim bar's label: the title, or the message's first words. */
export function collapsedLabel(b: { title?: string | null; message: string }, words = 8): string {
  if (b.title && b.title.trim()) return b.title.trim();
  const all = plainText(b.message).split(' ');
  return all.length > words ? `${all.slice(0, words).join(' ')}…` : all.join(' ');
}

const TONE_NAMES: Record<BannerTone, string> = { info: 'Notice', success: 'Notice', warning: 'Warning', critical: 'Important notice' };

/** The region's accessible name, as the starters: "Warning: Scheduled maintenance". */
export const bannerLabel = (b: { tone: BannerTone; title?: string | null }) =>
  b.title && b.title.trim() ? `${TONE_NAMES[b.tone]}: ${b.title.trim()}` : TONE_NAMES[b.tone];

/** What the list and buttons call a banner: its title, else the start of its message, else its id. */
export const bannerName = (b: SiteBanner) => (b.title && b.title.trim()) || collapsedLabel({ message: b.message }, 6) || b.id;
