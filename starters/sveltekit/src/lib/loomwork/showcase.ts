/**
 * Showcase section types (spec 059: the event-DJ demo, usable by any site): video hero, in-page navigation, mixes
 * with the persistent player, Spotify and Mixcloud embeds behind consent, theme nights, packages with add-ons, an
 * events calendar with Event JSON-LD and .ics downloads, video case studies, testimonials, a press-kit download, a
 * CMS form and social links. Framework-neutral view helpers; the components live next to the core sections.
 */
import type { FormPayload } from './forms';
import type { SocialLink } from './social';
import type { Track } from './player';
import type { Img } from './types';
import { hasImageCredit, imageObjectLd, type ImageCredit } from './commerce';
import { safeUrl } from './url';

/** What section components need beyond their fields: the site, the forms the page loaded, the query. */
export interface SectionContext {
  siteName?: string;
  siteUrl?: string;
  forms?: Record<string, FormPayload>;
  query?: Record<string, string>;
  turnstileSiteKey?: string;
  /** Demo sites: who really receives form messages. */
  formNote?: string;
  /** "Now" for the calendar (ISO); tests pin it. */
  now?: string;
  /** The site's social profiles (spec 062): a social_links section without its own links shows these. */
  social?: SocialLink[];
}

/** Section types with their own components (beyond the eight core ones). They get all resolved fields. */
export const SHOWCASE_SECTIONS = [
  'video_hero',
  'anchor_nav',
  'mix_list',
  'streaming_embeds',
  'theme_nights',
  'pricing_packages',
  'event_calendar',
  'case_studies',
  'testimonials',
  'epk_download',
  'form_embed',
  'social_links',
] as const;
export type ShowcaseSection = (typeof SHOWCASE_SECTIONS)[number];
export const isShowcaseSection = (type: string): type is ShowcaseSection => (SHOWCASE_SECTIONS as readonly string[]).includes(type);

// =============================================================================
// Media
// =============================================================================

const EXT: Record<string, { kind: 'image' | 'video' | 'audio' | 'document' | 'archive'; mime: string }> = {
  jpg: { kind: 'image', mime: 'image/jpeg' },
  jpeg: { kind: 'image', mime: 'image/jpeg' },
  png: { kind: 'image', mime: 'image/png' },
  webp: { kind: 'image', mime: 'image/webp' },
  avif: { kind: 'image', mime: 'image/avif' },
  gif: { kind: 'image', mime: 'image/gif' },
  svg: { kind: 'image', mime: 'image/svg+xml' },
  mp4: { kind: 'video', mime: 'video/mp4' },
  webm: { kind: 'video', mime: 'video/webm' },
  mov: { kind: 'video', mime: 'video/quicktime' },
  m4a: { kind: 'audio', mime: 'audio/mp4' },
  mp3: { kind: 'audio', mime: 'audio/mpeg' },
  ogg: { kind: 'audio', mime: 'audio/ogg' },
  opus: { kind: 'audio', mime: 'audio/ogg' },
  wav: { kind: 'audio', mime: 'audio/wav' },
  pdf: { kind: 'document', mime: 'application/pdf' },
  zip: { kind: 'archive', mime: 'application/zip' },
};

const extOf = (url: string) => /\.([a-z0-9]+)(?:$|[?#])/i.exec(url)?.[1]?.toLowerCase() ?? '';
/** What a media URL is, by its extension (images when unknown). */
export const mediaKind = (url: string) => EXT[extOf(url)]?.kind ?? 'image';
export const mediaMime = (url: string) => EXT[extOf(url)]?.mime;
/** The URL of a resolved media value (an Img, or a plain URL). */
/**
 * The rows of a repeater or reference-list field. A retired field is absent, and the delivery API leaves the raw id
 * where a reference's target is deleted or restricted, so anything that is not an object is dropped.
 */
export const rowsOf = (v: unknown): Array<Record<string, any>> =>
  (Array.isArray(v) ? v : []).filter((x): x is Record<string, any> => !!x && typeof x === 'object' && !Array.isArray(x));

export const srcOf = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as Img).src === 'string' ? (v as Img).src : undefined;

// =============================================================================
// Video hero
// =============================================================================

export interface VideoSource {
  src: string;
  type: string;
  /** Media query: the 1080p files for large screens only. */
  media?: string;
}

/** The hero's sources, best first: 1080p WebM and MP4 on large screens, then 720p, then whatever is left. */
export function videoSources(fields: Record<string, unknown>): VideoSource[] {
  const out: VideoSource[] = [];
  const add = (key: string, media?: string) => {
    const src = srcOf(fields[key]);
    if (src && mediaKind(src) === 'video') out.push({ src, type: mediaMime(src)!, ...(media && { media }) });
  };
  const small = srcOf(fields.video_webm_720) || srcOf(fields.video_mp4_720);
  add('video_webm', small ? '(min-width: 1024px)' : undefined);
  add('video_mp4', small ? '(min-width: 1024px)' : undefined);
  add('video_webm_720');
  add('video_mp4_720');
  return out;
}

/** Motion only when the visitor hasn't asked for less (prefers-reduced-motion) or for less data (Save-Data). */
export function heroMotionAllowed(env: { reducedMotion?: boolean; saveData?: boolean }): boolean {
  return !env.reducedMotion && !env.saveData;
}

// =============================================================================
// Mixes and waveforms
// =============================================================================

/** "15,70,95" or [0.1, 0.7] → `bars` levels between 0.04 and 1 (resampled by taking the peak of each slice). */
export function parseWaveform(value: unknown, bars = 64): number[] {
  const raw = Array.isArray(value)
    ? value.map(Number)
    : typeof value === 'string'
      ? value.split(/[,\s]+/).filter(Boolean).map(Number)
      : [];
  const nums = raw.filter((n) => Number.isFinite(n) && n >= 0);
  if (!nums.length) return [];
  const max = Math.max(...nums) || 1;
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    const a = Math.floor((i * nums.length) / bars);
    const b = Math.max(a + 1, Math.floor(((i + 1) * nums.length) / bars));
    const peak = Math.max(...nums.slice(a, b));
    out.push(Math.max(0.04, Math.round((peak / max) * 100) / 100));
  }
  return out;
}

/** A resolved mix item as a player track. */
export function trackFromMix(mix: Record<string, any>, artist?: string): Track | null {
  const src = srcOf(mix?.audio);
  if (!src) return null;
  const cover = srcOf(mix.cover_image ?? mix.image);
  return {
    id: String(mix.slug ?? mix.meta?.id ?? src),
    title: String(mix.title ?? mix.name ?? 'Untitled mix'),
    ...(artist && { artist }),
    src,
    ...(mediaMime(src) && { type: mediaMime(src) }),
    ...(cover && { cover }),
    ...(typeof mix.duration_seconds === 'number' && { duration: mix.duration_seconds }),
    waveform: parseWaveform(mix.waveform, 64),
    ...(mix.__card?.href && { href: mix.__card.href }),
  };
}

// =============================================================================
// Spotify and Mixcloud (consent-gated embeds)
// =============================================================================

export interface Embed {
  provider: 'spotify' | 'mixcloud';
  name: string;
  src: string;
  title: string;
  height: number;
}

/**
 * A Spotify embed from a share URL or URI: open.spotify.com/{playlist|album|artist|track|episode|show}/<id> or
 * spotify:<type>:<id>. Null for anything else.
 */
export function spotifyEmbed(url: string | null | undefined): Embed | null {
  if (!url) return null;
  const m =
    /^https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?(playlist|album|artist|track|episode|show)\/([A-Za-z0-9]{10,40})(?:[/?#]|$)/.exec(url.trim()) ??
    /^spotify:(playlist|album|artist|track|episode|show):([A-Za-z0-9]{10,40})$/.exec(url.trim());
  if (!m) return null;
  const [, type, id] = m;
  return { provider: 'spotify', name: 'Spotify', src: `https://open.spotify.com/embed/${type}/${id}?utm_source=loomwork`, title: `Spotify ${type} player`, height: type === 'track' || type === 'episode' ? 152 : 380 };
}

/** A Mixcloud widget from a show URL: https://www.mixcloud.com/<user>/<show>/. Null for anything else. */
export function mixcloudEmbed(url: string | null | undefined): Embed | null {
  if (!url) return null;
  const m = /^https:\/\/(?:www\.)?mixcloud\.com\/([A-Za-z0-9_-]{1,80})\/([A-Za-z0-9_-]{1,160})\/?$/.exec(url.trim());
  if (!m) return null;
  const feed = encodeURIComponent(`/${m[1]}/${m[2]}/`);
  return { provider: 'mixcloud', name: 'Mixcloud', src: `https://player-widget.mixcloud.com/widget/iframe/?hide_cover=1&feed=${feed}`, title: 'Mixcloud player', height: 120 };
}

/** Section types whose embeds set third-party cookies, and the providers they load. */
const EMBED_SECTIONS: Record<string, string[]> = { streaming_embeds: ['Spotify', 'Mixcloud'] };

/** The embed providers a site can show: from the page types' section components (for cookie settings and privacy). */
export function embedProvidersFor(pageTypes: Array<{ schema?: { components?: Record<string, unknown> } }>): string[] {
  const out = new Set<string>();
  for (const pt of pageTypes) for (const key of Object.keys(pt.schema?.components ?? {})) for (const p of EMBED_SECTIONS[key] ?? []) out.add(p);
  return [...out];
}

// =============================================================================
// Prices
// =============================================================================

export function formatPrice(amount: unknown, currency: unknown = 'USD', locale = 'en'): string {
  const n = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(n)) return '';
  const cur = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : 'USD';
  return new Intl.NumberFormat(locale, { style: 'currency', currency: cur, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
}

// =============================================================================
// Events: calendar, JSON-LD and .ics
// =============================================================================

export interface CalendarEvent {
  slug: string;
  name: string;
  summary?: string;
  start: string;
  end?: string;
  location?: string;
  address?: string;
  url?: string;
  href?: string | null;
  price?: number;
  currency?: string;
  availability?: string;
  status?: string;
  /** With credit and licence fields when the content carries them (spec 063). */
  image?: Img & ImageCredit;
  theme?: string;
}

export function toCalendarEvent(e: Record<string, any>): CalendarEvent | null {
  if (!e || typeof e.start_date !== 'string' || !e.name) return null;
  return {
    slug: String(e.slug ?? e.meta?.id ?? e.name),
    name: String(e.name),
    ...(e.summary && { summary: String(e.summary) }),
    start: e.start_date,
    ...(e.end_date && { end: e.end_date }),
    ...(e.location_name && { location: String(e.location_name) }),
    ...(e.location_address && { address: String(e.location_address) }),
    ...(typeof e.ticket_url === 'string' && safeUrl(e.ticket_url) && { url: safeUrl(e.ticket_url)! }),
    href: (e.__card?.href && safeUrl(e.__card.href)) || null,
    ...(typeof e.price === 'number' && { price: e.price }),
    ...(e.currency && { currency: String(e.currency) }),
    ...(e.availability && { availability: String(e.availability) }),
    ...(e.event_status && { status: String(e.event_status) }),
    ...(e.image && typeof e.image === 'object' && { image: e.image as Img & ImageCredit }),
    ...(e.theme_night && typeof e.theme_night === 'object' && e.theme_night.name && { theme: String(e.theme_night.name) }),
  };
}

/**
 * Upcoming events (not ended before `now`), soonest first, grouped by month ("January 2027"). The month is the
 * event's own calendar date (the date part of its ISO time, in the venue's offset), not the visitor's.
 */
export function calendarMonths(events: CalendarEvent[], now: Date, locale = 'en'): Array<{ label: string; events: CalendarEvent[] }> {
  const upcoming = events
    .filter((e) => new Date(e.end ?? e.start).getTime() >= now.getTime())
    .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  const months: Array<{ label: string; events: CalendarEvent[] }> = [];
  for (const e of upcoming) {
    const [y, m] = e.start.slice(0, 7).split('-').map(Number);
    const label = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y!, (m ?? 1) - 1, 1)));
    const last = months[months.length - 1];
    if (last?.label === label) last.events.push(e);
    else months.push({ label, events: [e] });
  }
  return months;
}

export interface AvailabilityDate {
  date: string;
  status: 'booked' | 'hold' | 'gig';
  label?: string;
  note?: string;
}

/** Availability items from `now` on, soonest first. */
export function availabilityDates(items: Array<Record<string, any>>, now: Date): AvailabilityDate[] {
  const today = now.toISOString().slice(0, 10);
  return items
    .filter((i) => i && typeof i.date === 'string' && ['booked', 'hold', 'gig'].includes(i.status))
    .map((i) => ({ date: i.date.slice(0, 10), status: i.status, ...(i.label && { label: String(i.label) }), ...(i.note && { note: String(i.note) }) }))
    .filter((d) => d.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export const AVAILABILITY_LABEL: Record<AvailabilityDate['status'], string> = { booked: 'Booked', hold: 'On hold', gig: 'Public event' };

/** schema.org Event JSON-LD for one event. */
export function eventJsonLd(e: CalendarEvent, siteUrl?: string): Record<string, unknown> {
  const abs = (u?: string | null) => (u && siteUrl && u.startsWith('/') ? `${siteUrl.replace(/\/+$/, '')}${u}` : u ?? undefined);
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.name,
    ...(e.summary && { description: e.summary }),
    startDate: e.start,
    ...(e.end && { endDate: e.end }),
    eventStatus: `https://schema.org/${e.status ?? 'EventScheduled'}`,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    ...(e.location && { location: { '@type': 'Place', name: e.location, ...(e.address && { address: e.address }) } }),
    ...(e.image && { image: hasImageCredit(e.image) ? imageObjectLd({ ...e.image, url: abs(e.image.src)! }) : abs(e.image.src) }),
    ...(e.href && { url: abs(e.href) }),
    ...(e.price !== undefined && {
      offers: { '@type': 'Offer', price: e.price, priceCurrency: e.currency ?? 'USD', ...(e.availability && { availability: `https://schema.org/${e.availability}` }), ...(e.url && { url: abs(e.url) }) },
    }),
  };
}

/** JSON for a <script type="application/ld+json"> block: `<` is escaped so the content can't close the tag. */
export const jsonLdText = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c');

const icsEscape = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Fold a content line at 75 octets (RFC 5545 §3.1), continuing with CRLF and a space. */
export function foldIcsLine(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += n;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** An iCalendar file (RFC 5545) with one VEVENT, for "Add to calendar". Times are written in UTC. */
export function eventIcs(e: CalendarEvent, opts: { siteName: string; siteUrl?: string; stamp?: Date }): string {
  const host = (() => {
    try {
      return opts.siteUrl ? new URL(opts.siteUrl).hostname : 'loomwork.site';
    } catch {
      return 'loomwork.site';
    }
  })();
  const end = e.end ?? new Date(new Date(e.start).getTime() + 3 * 3600_000).toISOString();
  const url = e.href ? (opts.siteUrl && e.href.startsWith('/') ? `${opts.siteUrl.replace(/\/+$/, '')}${e.href}` : e.href) : undefined;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//Loomwork//${icsEscape(opts.siteName)}//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.slug}@${host}`,
    `DTSTAMP:${icsDate((opts.stamp ?? new Date()).toISOString())}`,
    `DTSTART:${icsDate(e.start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEscape(e.name)}`,
    ...(e.summary ? [`DESCRIPTION:${icsEscape(e.summary)}`] : []),
    ...(e.location ? [`LOCATION:${icsEscape([e.location, e.address].filter(Boolean).join(', '))}`] : []),
    ...(url ? [`URL:${url}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldIcsLine).join('\r\n') + '\r\n';
}

/** A data: URL for an .ics file, for a download link that needs no server route. */
export const icsDataUrl = (ics: string) => `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;

// =============================================================================
// Links
// =============================================================================

/** An in-page anchor ("mixes" → "#mixes"), or a safe path or URL. */
export function anchorHref(anchor: unknown): string | null {
  if (typeof anchor !== 'string' || !anchor.trim()) return null;
  const a = anchor.trim();
  if (/^(\/|https?:\/\/|#)/.test(a)) return safeUrl(a);
  return /^[A-Za-z][\w-]*$/.test(a) ? `#${a}` : null;
}

/** A section's own anchor id, when its `anchor` field is a plain name. */
export const sectionId = (anchor: unknown) => (typeof anchor === 'string' && /^[A-Za-z][\w-]{0,60}$/.test(anchor.trim()) ? anchor.trim() : undefined);
