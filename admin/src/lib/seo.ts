/**
 * SEO, sharing and answer-engine helpers for the Admin UI (spec 039), plus a
 * client for the CMS API's SEO routes (through the CMS proxy, so everything
 * applies to the active environment).
 */
import { proxyFetch } from '@/lib/proxy-fetch';

// =============================================================================
// Types (mirror the API)
// =============================================================================

export interface FaqEntry {
  question: string;
  answer: string;
}

export interface HowToStep {
  name?: string | null;
  text: string;
  image?: string | null;
}

export interface SeoFields {
  /** Set by the API: which text fields hold variables it fills (spec 072) */
  variables?: string[] | null;
  title?: string | null;
  description?: string | null;
  canonical_url?: string | null;
  noindex?: boolean | null;
  nofollow?: boolean | null;
  focus_keyword?: string | null;
  og_title?: string | null;
  og_description?: string | null;
  og_image?: string | null;
  og_image_alt?: string | null;
  twitter_card?: 'summary' | 'summary_large_image' | null;
  answer?: string | null;
  faq?: FaqEntry[] | null;
  howto?: { name?: string | null; description?: string | null; total_time?: string | null; steps: HowToStep[] } | null;
  schema_type?: string | null;
  json_ld_extra?: Record<string, unknown> | Array<Record<string, unknown>> | null;
}

export interface ResolvedSeo {
  title: string;
  description: string | null;
  url: string | null;
  canonical: string | null;
  robots: string;
  answer: string | null;
  open_graph: { title: string; description: string | null; url: string | null; type: string; image: string | null; image_alt: string | null; site_name: string | null; locale: string };
  twitter: { card: string; site: string | null; title: string; description: string | null; image: string | null; image_alt: string | null };
  alternates: Array<{ hreflang: string; href: string }>;
  json_ld: Array<Record<string, unknown>>;
}

export interface SiteSettings {
  name?: string | null;
  base_url?: string | null;
  default_locale?: string | null;
  title_separator?: string | null;
  /** Spec 072: templates for every kind whose type sets none */
  seo_defaults?: { title_template?: string | null; description_template?: string | null } | null;
  default_og_image?: string | null;
  twitter_site?: string | null;
  organization?: {
    name?: string | null;
    type?: string | null;
    logo?: string | null;
    url?: string | null;
    same_as?: string[] | null;
    telephone?: string | null;
    email?: string | null;
    price_range?: string | null;
    address?: { street?: string | null; locality?: string | null; region?: string | null; postal_code?: string | null; country?: string | null } | null;
    opening_hours?: string[] | null;
  } | null;
  noindex?: boolean | null;
  ai_crawlers?: Record<string, 'allow' | 'disallow'> | null;
  llms?: { summary?: string | null; include_types?: string[] | null } | null;
  posts?: { url_pattern?: string | null } | null;
  search_url_template?: string | null;
}

export interface Redirect {
  id: string;
  from: string;
  to: string;
  status: number;
  is_active: boolean;
  hits: number;
  created: string;
  updated: string;
}

export type Severity = 'error' | 'warning' | 'info';

export interface AuditFinding {
  severity: Severity;
  code: string;
  message: string;
  item: { kind: 'page' | 'post' | 'collection_item'; type: string | null; slug: string | null; id: number | null; locale: string; title: string; url: string | null } | null;
}

export interface AuditReport {
  summary: Record<Severity, number>;
  checked: number;
  findings: AuditFinding[];
}

/** Common AI crawlers shown as toggles in Settings → SEO. */
export const AI_CRAWLERS = ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'CCBot'] as const;

export const SCHEMA_TYPES = ['WebPage', 'Article', 'BlogPosting', 'NewsArticle', 'Product', 'Event', 'Recipe', 'LocalBusiness', 'Restaurant', 'Person', 'FAQPage', 'HowTo'] as const;

// =============================================================================
// Limits, text helpers and generators
// =============================================================================

/** Max from CLAUDE.md field limits; recommended is what search results show. */
export const SEO_LIMITS = {
  title: { recommended: 60, max: 255 },
  description: { recommended: 160, max: 500 },
} as const;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function stripHtml(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#?\w+);/g, (m, c: string) => ENTITIES[c.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Cut text for a search or share preview, at a word, with an ellipsis. */
export function truncateForPreview(text: string, limit: number): { text: string; truncated: boolean } {
  if (text.length <= limit) return { text, truncated: false };
  const cut = text.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  const base = (space > limit / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '');
  return { text: `${base} …`, truncated: true };
}

export type CounterState = 'empty' | 'ok' | 'long' | 'over';

export function counterState(length: number, recommended: number, max: number): CounterState {
  if (length === 0) return 'empty';
  if (length <= recommended) return 'ok';
  if (length <= max) return 'long';
  return 'over';
}

function sentences(text: string): string[] {
  return text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
}

/** A meta description from the content: whole sentences within 160 characters. */
export function generateDescription(htmlOrText: string, max: number = SEO_LIMITS.description.recommended): string {
  const text = stripHtml(htmlOrText);
  if (!text) return '';
  let out = '';
  for (const s of sentences(text)) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > max) break;
    out = next;
  }
  if (out) return out;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '')}…`;
}

/** An answer summary for answer engines: whole sentences, 40-60 words where possible. */
export function generateAnswer(htmlOrText: string): string {
  const text = stripHtml(htmlOrText);
  if (!text) return '';
  const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
  let out = '';
  for (const s of sentences(text)) {
    const next = out ? `${out} ${s}` : s;
    if (words(next) > 60) break;
    out = next;
    if (words(out) >= 40) break;
  }
  if (words(out) >= 40 || words(text) <= 60) return out || text;
  return text.split(/\s+/).slice(0, 55).join(' ').replace(/[,;:]$/, '') + '…';
}

export function firstParagraph(html: string): string {
  const m = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(html);
  return stripHtml(m ? m[1]! : html).slice(0, 500);
}

/**
 * Before saving: empty strings and lists become null so the API clears them.
 *
 * With `loaded` (the values as they were read), only what changed is sent. The API checks the variables of every
 * SEO text it is sent (spec 072): text saved before there were variables, which may hold braces that are not
 * one, must not stop someone from saving a change to something else.
 */
export function cleanSeo(seo: SeoFields, loaded?: SeoFields | null): SeoFields {
  const out: Record<string, unknown> = {};
  const was = (loaded ?? {}) as Record<string, unknown>;
  const all = loaded ? new Set([...Object.keys(seo), ...Object.keys(was)]) : new Set(Object.keys(seo));
  for (const k of all) {
    // Which fields hold variables is the API's note, not something to send
    if (k === 'variables') continue;
    const v = (seo as Record<string, unknown>)[k];
    const clean = typeof v === 'string' ? (v.trim() === '' ? null : v) : Array.isArray(v) ? (v.length ? v : null) : (v ?? null);
    if (loaded && JSON.stringify(clean) === JSON.stringify(was[k] ?? null)) continue;
    out[k] = clean;
  }
  return out as SeoFields;
}

// =============================================================================
// Checklist
// =============================================================================

export interface ChecklistInput {
  title: string;
  description: string;
  focusKeyword: string;
  firstParagraph: string;
  image: string;
  imageAlt: string;
  answer: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export function seoChecklist(input: ChecklistInput): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const add = (id: string, label: string, status: ChecklistItem['status'], detail: string) => items.push({ id, label, status, detail });

  const t = input.title.trim().length;
  add('title_length', 'Title length', t === 0 ? 'fail' : t > SEO_LIMITS.title.recommended ? 'warn' : 'pass',
    t === 0 ? 'Add a title.' : `${t} of ${SEO_LIMITS.title.recommended} characters shown in search results.`);
  const d = input.description.trim().length;
  add('description_length', 'Description length', d === 0 ? 'fail' : d > SEO_LIMITS.description.recommended ? 'warn' : 'pass',
    d === 0 ? 'Add a meta description.' : `${d} of ${SEO_LIMITS.description.recommended} characters shown in search results.`);

  const kw = input.focusKeyword.trim().toLowerCase();
  const has = (s: string) => s.toLowerCase().includes(kw);
  for (const [id, label, text] of [
    ['keyword_title', 'Focus keyword in title', input.title],
    ['keyword_description', 'Focus keyword in description', input.description],
    ['keyword_first_paragraph', 'Focus keyword in first paragraph', input.firstParagraph],
  ] as const) {
    if (!kw) add(id, label, 'warn', 'Set a focus keyword to check this.');
    else add(id, label, has(text) ? 'pass' : 'warn', has(text) ? 'Found.' : `"${input.focusKeyword.trim()}" not found.`);
  }

  if (!input.image) add('image_alt', 'Image alt text', 'warn', 'No sharing image; add one so links look good when shared.');
  else add('image_alt', 'Image alt text', input.imageAlt.trim() ? 'pass' : 'fail', input.imageAlt.trim() ? 'Set.' : 'Describe the image for screen readers and search.');

  const words = input.answer.trim() ? input.answer.trim().split(/\s+/).length : 0;
  add('answer', 'Answer summary', words >= 40 && words <= 60 ? 'pass' : 'warn',
    words === 0 ? 'Add a 40-60 word answer for answer engines.' : `${words} words; aim for 40-60.`);
  return items;
}

// =============================================================================
// API client (through /api/cms)
// =============================================================================

/** A readable message from an API error body; field errors may be flat or nested under `details.errors`. */
export function formatApiError(body: Record<string, unknown>, status: number): string {
  const details = body.details as Record<string, unknown> | undefined;
  const fields = (details?.errors && typeof details.errors === 'object' ? details.errors : details) as Record<string, unknown> | undefined;
  const text = (v: unknown): string =>
    Array.isArray(v) ? v.map(text).filter(Boolean).join(', ') : typeof v === 'string' || typeof v === 'number' ? String(v) : '';
  const parts = fields ? Object.entries(fields).map(([k, v]) => (text(v) ? `${k}: ${text(v)}` : '')).filter(Boolean) : [];
  return parts.join('; ') || (typeof body.error === 'string' && body.error) || (typeof body.message === 'string' && body.message) || `Request failed (${status})`;
}

export async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await proxyFetch(`/api/cms${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('Content-Type') ?? '';
  if (!type.includes('json')) {
    const text = await res.text();
    if (!res.ok) throw new Error(text || `Request failed (${res.status})`);
    return text as T;
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(formatApiError(body, res.status));
  }
  return body as T;
}

export const seoApi = {
  async getSite(): Promise<SiteSettings> {
    return (await call<{ data: SiteSettings }>('/admin/seo/site/')).data;
  },
  async saveSite(site: SiteSettings): Promise<SiteSettings> {
    return (await call<{ data: SiteSettings }>('/admin/seo/site/', { method: 'PUT', body: JSON.stringify(site) })).data;
  },
  async audit(environmentType?: string): Promise<AuditReport> {
    const q = environmentType ? `?environment=${encodeURIComponent(environmentType.toLowerCase())}` : '';
    return (await call<{ data: AuditReport }>(`/admin/seo/audit/${q}`)).data;
  },
  robotsTxt: () => call<string>('/seo/robots.txt'),
  llmsTxt: () => call<string>('/seo/llms.txt'),
  async listRedirects(q?: string, page = 1): Promise<{ data: Redirect[]; meta: { count: number; next_page: number | null; previous_page: number | null } }> {
    const params = new URLSearchParams({ page: String(page), page_size: '50', ...(q ? { q } : {}) });
    return call(`/admin/redirects/?${params}`);
  },
  async createRedirect(input: { from: string; to: string; status: number; is_active?: boolean }): Promise<Redirect> {
    return (await call<{ data: Redirect }>('/admin/redirects/', { method: 'POST', body: JSON.stringify(input) })).data;
  },
  async updateRedirect(id: string, input: Partial<{ from: string; to: string; status: number; is_active: boolean }>): Promise<Redirect> {
    return (await call<{ data: Redirect }>(`/admin/redirects/${id}/`, { method: 'PATCH', body: JSON.stringify(input) })).data;
  },
  deleteRedirect: (id: string) => call<void>(`/admin/redirects/${id}/`, { method: 'DELETE' }),
};

/** Where to edit the item a finding is about. */
export function editorHref(item: NonNullable<AuditFinding['item']>): string | null {
  if (item.kind === 'page' && item.slug) return `/content/pages/${item.type ?? '*'}/${item.slug}`;
  if (item.kind === 'post' && item.slug) return `/content/posts/${item.slug}`;
  if (item.kind === 'collection_item' && item.type && item.id !== null) return `/content/collections/${item.type}/${item.id}`;
  return null;
}

/**
 * The names of the SEO fields as the SEO tab shows them (`components/seo/seo-panel.tsx`), for screens that name
 * a field without showing its control: the History tab (spec 083). A test keeps the two in step.
 */
export const SEO_FIELD_LABELS: Record<string, string> = {
  title: 'SEO title',
  description: 'Meta description',
  focus_keyword: 'Focus keyword',
  canonical_url: 'Canonical URL',
  noindex: 'Hide from search engines (noindex)',
  nofollow: "Don't follow links (nofollow)",
  og_title: 'Share title',
  og_description: 'Share description',
  og_image: 'Sharing image',
  og_image_alt: 'Image alt text',
  twitter_card: 'X card',
  answer: 'Answer summary',
  faq: 'FAQ',
  howto: 'How-to',
  schema_type: 'Schema type',
  json_ld_extra: 'Extra JSON-LD',
};
