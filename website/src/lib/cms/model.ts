/**
 * The website's view of its CMS content (the `loomwork-site` sample set: samples/loomwork-site). Pure functions that
 * turn delivery API responses into what the pages render, tolerant of missing fields and of references in either
 * shape (a numeric item id, or the expanded item `{ meta: { id }, ...fields }` the API returns with `levels`).
 */

import { sanitizeCmsHtml } from '../safe-html';
import { safeUrl } from '../safe-url';

export type Fields = Record<string, unknown>;
export interface ItemLike {
  meta: { id: number };
  [key: string]: unknown;
}
export interface PageLike {
  slug: string;
  title?: string;
  page_type?: string | null;
  fields: Fields;
  seo_fields?: { title?: string; description?: string; variables?: string[] | null } | null;
  /** The resolved SEO block: what `seo_fields` says once its variables are filled */
  seo?: { title?: string; description?: string | null } | null;
  updated?: string;
  published?: string | null;
}

export interface Pic {
  light: string;
  dark: string | null;
  alt: string;
}
export interface Link {
  label: string;
  href: string;
}
export interface Section {
  type: string;
  fields: Fields;
}

export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One entry per non-empty line. */
export const lines = (v: unknown): string[] =>
  typeof v === 'string'
    ? v
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

/** A light/dark image pair from `<key>`, `<key>_dark` and `<key>_alt`. */
export function pic(fields: Fields, key = 'image'): Pic | null {
  const light = str(fields[key]);
  if (!light) return null;
  return { light, dark: str(fields[`${key}_dark`]), alt: str(fields[`${key}_alt`]) ?? '' };
}

export function link(label: unknown, href: unknown): Link | null {
  const l = str(label);
  const h = str(href);
  if (!l || !h) return null;
  const safe = safeUrl(h);
  return safe === '#' && !h.startsWith('#') ? null : { label: l, href: safe };
}

/** The item id of a collection reference: a number (or numeric string), or an expanded item. */
export function refId(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  if (v && typeof v === 'object' && typeof (v as ItemLike).meta?.id === 'number') return (v as ItemLike).meta.id;
  return null;
}

export function byRef<T extends ItemLike>(items: T[], ref: unknown): T | null {
  const id = refId(ref);
  return id === null ? null : (items.find((i) => i.meta.id === id) ?? null);
}

/** By `sort_order` (items without one last), then by name. */
export function sortItems<T extends ItemLike>(items: T[]): T[] {
  const order = (i: T) => num(i.sort_order) ?? Number.MAX_SAFE_INTEGER;
  const name = (i: T) => String(i.name ?? i.question ?? i.title ?? '');
  return [...items].sort((a, b) => order(a) - order(b) || name(a).localeCompare(name(b)));
}

/** "Features | Loomwork" → "Features"; "Loomwork: open-source headless CMS" → "open-source headless CMS". */
export function plainTitle(title: string): string {
  return title.replace(/\s*[|·–-]\s*Loomwork\s*$/i, '').replace(/^Loomwork:\s*/i, '').trim();
}

export function sections(v: unknown): Section[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((s) => {
    if (!s || typeof s !== 'object') return [];
    const o = s as { type?: unknown; component?: unknown; fields?: unknown };
    const type = str(o.type === 'generic' ? o.component : (o.type ?? o.component));
    return type ? [{ type, fields: (o.fields && typeof o.fields === 'object' ? o.fields : {}) as Fields }] : [];
  });
}

export interface PageView {
  slug: string;
  title: string;
  description: string;
  eyebrow: string | null;
  headline: string;
  subheadline: string | null;
  hero: Pic | null;
  primary: Link | null;
  secondary: Link | null;
  sections: Section[];
  fields: Fields;
  updated: Date | null;
}

/**
 * The SEO title or description an editor wrote for the item itself. When it holds variables (the API says which
 * fields do), the text is the resolved one from `seo`, not the template.
 */
function ownSeo(item: { seo_fields?: { title?: string; description?: string; variables?: string[] | null } | null; seo?: { title?: string; description?: string | null } | null }, field: 'title' | 'description'): string | null {
  const written = str(item.seo_fields?.[field]);
  if (!written) return null;
  return item.seo_fields?.variables?.includes(field) ? (str(item.seo?.[field]) ?? null) : written;
}

export function pageView(page: PageLike): PageView {
  const f = page.fields ?? {};
  const seoTitle = ownSeo(page, 'title');
  const headline = str(f.headline) ?? str(page.title) ?? page.slug;
  const subheadline = str(f.subheadline) ?? str(f.intro) ?? str(f.summary);
  return {
    slug: page.slug,
    title: seoTitle ? plainTitle(seoTitle) : (str(page.title) ?? headline),
    description: ownSeo(page, 'description') ?? subheadline ?? headline,
    eyebrow: str(f.eyebrow),
    headline,
    subheadline,
    hero: pic(f, 'hero_image'),
    primary: link(f.primary_cta_label, f.primary_cta_url),
    secondary: link(f.secondary_cta_label, f.secondary_cta_url),
    sections: sections(f.sections),
    fields: f,
    updated: page.updated ? new Date(page.updated) : null,
  };
}

/** Seconds as a length people read: 0:45, 1:32, 1:00:05. */
export function formatLength(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const t = Math.round(seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Seconds as an ISO 8601 duration for structured data: PT1M32S. */
export function isoDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  const t = Math.round(seconds);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${s ? `${s}S` : ''}`;
}

/** An item of the `videos` collection: a product video served from the CMS media library. */
export interface VideoView {
  id: number;
  slug: string;
  title: string;
  src: string;
  poster: string | null;
  posterAlt: string;
  caption: string | null;
  description: string | null;
  /** Seconds */
  duration: number | null;
  /** 1:32 */
  length: string | null;
  uploadDate: string | null;
  transcript: string[];
}

export function videoView(i: ItemLike): VideoView | null {
  const src = str(i.video);
  const title = str(i.title);
  if (!src || !title) return null;
  const duration = num(i.duration);
  return {
    id: i.meta.id,
    slug: str(i.slug) ?? String(i.meta.id),
    title,
    src,
    poster: str(i.poster),
    posterAlt: str(i.poster_alt) ?? '',
    caption: str(i.caption),
    description: str(i.description),
    duration,
    length: formatLength(duration),
    uploadDate: str(i.upload_date),
    transcript: lines(i.transcript),
  };
}

/** The video a reference points at, among the loaded videos (a numeric id or an expanded item). */
export function videoByRef(videos: VideoView[], ref: unknown): VideoView | null {
  const id = refId(ref);
  if (id !== null) return videos.find((v) => v.id === id) ?? null;
  return null;
}

export interface FeatureView {
  id: number;
  slug: string;
  name: string;
  status: string;
  summary: string;
  points: string[];
  image: Pic | null;
  doc: Link | null;
  highlight: boolean;
  video: VideoView | null;
}

export function featureView(i: ItemLike, videos: VideoView[] = []): FeatureView {
  return {
    id: i.meta.id,
    slug: str(i.slug) ?? String(i.meta.id),
    name: str(i.name) ?? '',
    status: str(i.status) ?? 'Available',
    summary: str(i.summary) ?? '',
    points: lines(i.points),
    image: pic(i),
    doc: link(i.doc_label, i.doc_url),
    highlight: i.highlight === true,
    video: videoByRef(videos, i.video),
  };
}

export interface FrameworkView {
  id: number;
  slug: string;
  name: string;
  tagline: string | null;
  rendering: string | null;
  hosts: string | null;
  client: string | null;
  port: number | null;
  devCommand: string | null;
  image: Pic | null;
  href: string;
}

export function frameworkView(i: ItemLike): FrameworkView {
  const slug = str(i.slug) ?? String(i.meta.id);
  return {
    id: i.meta.id,
    slug,
    name: str(i.name) ?? slug,
    tagline: str(i.tagline),
    rendering: str(i.rendering),
    hosts: str(i.hosts),
    client: str(i.client),
    port: num(i.port),
    devCommand: str(i.dev_command),
    image: pic(i),
    href: `/start/${slug}/`,
  };
}

export interface DemoView {
  id: number;
  slug: string;
  name: string;
  url: string;
  host: string;
  summary: string;
  featuresShown: string[];
  image: Pic | null;
  framework: FrameworkView | null;
  sampleSet: string | null;
  sourceUrl: string | null;
}

export function demoView(i: ItemLike, frameworks: ItemLike[]): DemoView {
  const url = str(i.url) ?? '';
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* keep the raw value */
  }
  const fw = byRef(frameworks, i.framework) ?? (i.framework && typeof i.framework === 'object' ? (i.framework as ItemLike) : null);
  return {
    id: i.meta.id,
    slug: str(i.slug) ?? String(i.meta.id),
    name: str(i.name) ?? '',
    url,
    host,
    summary: str(i.summary) ?? '',
    featuresShown: lines(i.features_shown),
    image: pic(i, 'screenshot'),
    framework: fw ? frameworkView(fw) : null,
    sampleSet: str(i.sample_set),
    sourceUrl: str(i.source_url),
  };
}

export interface FaqView {
  id: number;
  slug: string;
  question: string;
  html: string;
  topic: string | null;
}

export const faqView = (i: ItemLike): FaqView => ({
  id: i.meta.id,
  slug: str(i.slug) ?? String(i.meta.id),
  question: str(i.question) ?? '',
  html: sanitizeCmsHtml(str(i.answer) ?? ''),
  topic: str(i.topic),
});

export interface QuickStartView {
  slug: string;
  title: string;
  description: string;
  headline: string;
  summary: string;
  minutes: number | null;
  prerequisites: string[];
  steps: Array<{ title: string; html: string; command: string | null; language: string }>;
  deployHtml: string | null;
  framework: FrameworkView | null;
  demo: DemoView | null;
}

export function quickStartView(page: PageLike, frameworks: ItemLike[], demos: ItemLike[]): QuickStartView {
  const f = page.fields ?? {};
  const base = pageView(page);
  const fw = byRef(frameworks, f.framework);
  const demo = byRef(demos, f.demo);
  const steps = Array.isArray(f.steps) ? (f.steps as Fields[]) : [];
  return {
    slug: page.slug,
    title: base.title,
    description: base.description,
    headline: base.headline,
    summary: str(f.summary) ?? '',
    minutes: num(f.time_minutes),
    prerequisites: (Array.isArray(f.prerequisites) ? f.prerequisites : []).map(str).filter((x): x is string => !!x),
    steps: steps
      .filter((s) => s && typeof s === 'object' && str(s.title))
      .map((s) => ({
        title: str(s.title)!,
        html: sanitizeCmsHtml(str(s.text) ?? ''),
        command: str(s.command),
        language: str(s.command_language) ?? 'bash',
      })),
    deployHtml: str(f.deploy) ? sanitizeCmsHtml(str(f.deploy)) : null,
    framework: fw ? frameworkView(fw) : null,
    demo: demo ? demoView(demo, frameworks) : null,
  };
}

export interface PostLike {
  slug: string;
  title: string;
  summary?: string | null;
  body?: string;
  published: string | null;
  updated?: string;
  featured_image?: string | null;
  featured_image_alt?: string | null;
  author?: { first_name?: string; last_name?: string } | null;
  categories?: Array<{ name: string; slug: string }>;
  tags?: Array<{ name: string; slug: string }>;
  seo_fields?: { title?: string; description?: string; variables?: string[] | null } | null;
  /** The resolved SEO block: what `seo_fields` says once its variables are filled */
  seo?: { title?: string; description?: string | null } | null;
}

export interface PostView {
  slug: string;
  path: string;
  title: string;
  description: string;
  html: string;
  published: Date;
  updated: Date;
  author: string;
  categories: string[];
  tags: string[];
  image: Pic | null;
}

export function postView(p: PostLike): PostView {
  const published = new Date(p.published ?? p.updated ?? 0);
  const author = [p.author?.first_name, p.author?.last_name].filter(Boolean).join(' ') || 'The Loomwork team';
  return {
    slug: p.slug,
    path: `/blog/${p.slug}/`,
    title: p.title,
    description: ownSeo(p, 'description') ?? str(p.summary) ?? p.title,
    html: sanitizeCmsHtml(p.body ?? ''),
    published,
    updated: p.updated ? new Date(p.updated) : published,
    author,
    categories: (p.categories ?? []).map((c) => c.name),
    tags: (p.tags ?? []).map((t) => t.name),
    image: p.featured_image ? { light: p.featured_image, dark: null, alt: p.featured_image_alt ?? '' } : null,
  };
}
