import { docPlaces } from '../docs/doc-places.js';
import { PUBLIC_ONLY } from '../visitor-access/access.js';
/**
 * Environment-wide SEO outputs (spec 039): sitemaps, robots.txt, llms.txt and
 * the SEO audit, all computed from the same resolved entries.
 */
import { prisma } from '../../shared/database/client.js';
import { typeConfigFor } from './resolve-seo.js';
import { itemSubject, pageSubject, postSubject, resolveSubject, type SeoSubject } from './seo-items.js';
import { loadSeoContext, type SeoContext } from './site.service.js';
import {
  buildLlmsFullTxt,
  buildLlmsTxt,
  buildRobotsTxt,
  buildSitemap,
  buildSitemapIndex,
  itemToMarkdown,
  matchRedirect,
  normalizePath,
  type LlmsSection,
  type SitemapEntry,
} from './seo.output.js';
import type { ResolvedSeo, SeoItemKind, TypeSeoConfig } from './seo.types.js';
import { validateJsonLd } from './json-ld-validate.js';
import { withMedia } from './seo-media.js';
import { sitemapMedia } from './media-objects.js';

export interface SeoEntry {
  kind: SeoItemKind;
  /** The record's id (page, post or collection item). */
  resourceId: string;
  /** 'pages', 'posts' or a collection key */
  section: string;
  sectionName: string;
  locale: string;
  locales: string[];
  subject: SeoSubject;
  type: TypeSeoConfig;
  resolved: ResolvedSeo;
  updated: Date;
  published: boolean;
  /** HTML and text the item holds, for link checks */
  content: string;
}

/** Latest version per locale (highest version number). */
function latestPerLocale<V extends { locale: string; versionNumber: number }>(versions: V[]): V[] {
  const map = new Map<string, V>();
  for (const v of versions) {
    const cur = map.get(v.locale);
    if (!cur || v.versionNumber > cur.versionNumber) map.set(v.locale, v);
  }
  return [...map.values()];
}

function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => allStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => allStrings(v, out));
  return out;
}

/**
 * Every item of the environment with its resolved SEO, one entry per locale.
 * `publishedOnly` gives what the live site shows; otherwise the latest version of everything.
 */
export async function collectEntries(
  organizationId: string,
  publishedOnly: boolean,
  ctx?: SeoContext,
  /** One item only (spec 070: an item's share cards), instead of the whole environment. */
  only?: { kind: SeoItemKind; id: string }
): Promise<{ ctx: SeoContext; entries: SeoEntry[] }> {
  const baseCtx = ctx ?? (await loadSeoContext(organizationId));
  // Spec 073: what the live site shows to anyone (sitemaps, llms.txt, share cards) never holds a restricted
  // item, whoever asks. The audit of everything (`publishedOnly` false) does.
  const live = { organizationId, deletedAt: null, ...(publishedOnly && { status: 'PUBLISHED' as const, ...PUBLIC_ONLY }), ...(only && { id: only.id }) };
  const wants = (kind: SeoItemKind): boolean => !only || only.kind === kind;
  const versionWhere = publishedOnly ? { isDraft: false } : {};

  const [pages, posts, items] = await Promise.all([
    wants('page') ? prisma.page.findMany({ where: live, include: { pageType: true, versions: { where: versionWhere } }, orderBy: { slug: 'asc' } }) : [],
    wants('post') ? prisma.post.findMany({ where: live, include: { author: true, versions: { where: versionWhere } }, orderBy: { publishedAt: 'desc' } }) : [],
    wants('collection_item')
      ? prisma.collectionItem.findMany({ where: live, include: { collection: true, versions: { where: versionWhere } }, orderBy: { numericId: 'asc' } })
      : [],
  ]);
  // One media lookup for every image and video the items use (spec 063)
  const seoCtx = baseCtx.media
    ? baseCtx
    : await withMedia(baseCtx, organizationId, [pages.map((p) => p.versions), posts.map((p) => p.versions), items.map((i) => i.versions)]);

  const entries: SeoEntry[] = [];
  const add = (
    kind: SeoItemKind,
    section: string,
    sectionName: string,
    record: { id: string; status: string; updatedAt: Date },
    versions: Array<{ locale: string; versionNumber: number }>,
    subjectFor: (v: never) => SeoSubject,
    contentFor: (v: never) => string
  ) => {
    const latest = latestPerLocale(versions);
    const locales = seoCtx.locales.filter((l) => latest.some((v) => v.locale === l));
    for (const v of latest) {
      const subject = subjectFor(v as never);
      entries.push({
        kind,
        resourceId: record.id,
        section,
        sectionName,
        locale: v.locale,
        locales: locales.length ? locales : [v.locale],
        subject,
        type: typeConfigFor(kind, subject.type, seoCtx.site),
        resolved: resolveSubject(seoCtx, subject, v.locale, locales.length ? locales : [v.locale]),
        updated: record.updatedAt,
        published: record.status === 'PUBLISHED',
        content: contentFor(v as never),
      });
    }
  };

  // Spec 075: a doc page is listed where it lives (its workspace's URL pattern, version and path), is noindex in
  // an older version, and is canonical in the latest. One of a version that is not published is on no site.
  const places = pages.some((p) => p.docVersionId) ? await docPlaces(organizationId, only ? pages[0]?.docVersionId : null) : null;
  for (const p of pages) {
    const place = p.docVersionId ? places?.get(p.id) : undefined;
    if (p.docVersionId && (!place || (publishedOnly && !place.delivered))) continue;
    const subjectOf = (v: (typeof p.versions)[number]) => {
      const subject = pageSubject(p, v);
      if (place) {
        subject.type = { ...(subject.type ?? {}), url_pattern: place.urlPath };
        subject.item.noindex = place.noindex;
        subject.item.canonical_path = place.canonicalPath;
      }
      return subject;
    };
    add('page', 'pages', 'Pages', p, p.versions, subjectOf, (v: (typeof p.versions)[number]) => allStrings(v.fields).join('\n'));
  }
  for (const p of posts) {
    add('post', 'posts', 'Posts', p, p.versions, (v: (typeof p.versions)[number]) => postSubject(p, v), (v: (typeof p.versions)[number]) => v.body);
  }
  for (const i of items) {
    add('collection_item', i.collection.key, i.collection.name, i, i.versions, (v: (typeof i.versions)[number]) => itemSubject(i, v), (v: (typeof i.versions)[number]) => allStrings(v.fields).join('\n'));
  }
  return { ctx: seoCtx, entries };
}

const isIndexable = (e: SeoEntry) => !!e.resolved.url && !e.resolved.robots.startsWith('noindex');

/** One entry per item: the default-locale version, or the first locale it has. */
function primaryEntries(ctx: SeoContext, entries: SeoEntry[]): SeoEntry[] {
  const byItem = new Map<string, SeoEntry>();
  for (const e of entries) {
    const key = `${e.kind}:${e.section}:${e.subject.item.slug}:${e.subject.item.id ?? ''}`;
    const cur = byItem.get(key);
    if (!cur || (e.locale === ctx.defaultLocale && cur.locale !== ctx.defaultLocale)) byItem.set(key, e);
  }
  return [...byItem.values()];
}

const baseUrl = (ctx: SeoContext) => (ctx.site.base_url ? ctx.site.base_url.replace(/\/+$/, '') : '');

function sitemapSections(ctx: SeoContext, entries: SeoEntry[]): Map<string, SeoEntry[]> {
  const sections = new Map<string, SeoEntry[]>();
  if (ctx.site.noindex) return sections;
  for (const e of primaryEntries(ctx, entries)) {
    if (!isIndexable(e) || e.type.sitemap?.include === false) continue;
    if (e.resolved.canonical !== e.resolved.url) continue; // canonicalized elsewhere
    sections.set(e.section, [...(sections.get(e.section) ?? []), e]);
  }
  return sections;
}

export async function sitemapIndex(organizationId: string): Promise<string> {
  const { ctx, entries } = await collectEntries(organizationId, true);
  const sections = sitemapSections(ctx, entries);
  const order = [...sections.keys()].sort((a, b) => (a === 'pages' ? -1 : b === 'pages' ? 1 : a === 'posts' ? -1 : b === 'posts' ? 1 : a.localeCompare(b)));
  return buildSitemapIndex(
    order.map((name) => ({
      loc: `${baseUrl(ctx)}/sitemaps/${name}.xml`,
      lastmod: new Date(Math.max(...sections.get(name)!.map((e) => e.updated.getTime()))).toISOString(),
    }))
  );
}

/** A child sitemap, or null when the section doesn't exist. */
export async function sitemapFor(organizationId: string, name: string): Promise<string | null> {
  const { ctx, entries } = await collectEntries(organizationId, true);
  const known = new Set(['pages', 'posts', ...entries.map((e) => e.section)]);
  if (!known.has(name)) {
    const collection = await prisma.collection.findFirst({ where: { organizationId, key: name }, select: { id: true } });
    if (!collection) return null;
  }
  const list = sitemapSections(ctx, entries).get(name) ?? [];
  return buildSitemap(
    list.map((e): SitemapEntry => {
      const media = sitemapMedia(e.subject.item, e.resolved, ctx.media ?? (() => null), ctx.site.default_og_image);
      return {
        loc: e.resolved.canonical!,
        lastmod: e.updated.toISOString(),
        changefreq: e.type.sitemap?.changefreq ?? null,
        priority: e.type.sitemap?.priority ?? null,
        alternates: e.locales.length > 1 ? e.resolved.alternates : [],
        images: media.images,
        videos: media.videos,
      };
    })
  );
}

export async function robotsTxt(organizationId: string): Promise<string> {
  return buildRobotsTxt((await loadSeoContext(organizationId)).site);
}

async function llmsEntries(organizationId: string): Promise<{ ctx: SeoContext; sections: Array<{ title: string; entries: SeoEntry[] }> }> {
  const { ctx, entries } = await collectEntries(organizationId, true);
  const include = ctx.site.llms?.include_types?.length ? ctx.site.llms.include_types : ['pages', 'posts'];
  const primary = ctx.site.noindex ? [] : primaryEntries(ctx, entries).filter(isIndexable);
  const sections = include.map((section) => {
    const list = primary.filter((e) => e.section === section);
    return { title: list[0]?.sectionName ?? (section === 'pages' ? 'Pages' : section === 'posts' ? 'Posts' : section), entries: list };
  });
  return { ctx, sections };
}

export async function llmsTxt(organizationId: string): Promise<string> {
  const { ctx, sections } = await llmsEntries(organizationId);
  const out: LlmsSection[] = sections.map((s) => ({
    title: s.title,
    entries: s.entries.map((e) => ({ title: e.subject.item.title, url: e.resolved.canonical, description: e.resolved.description })),
  }));
  return buildLlmsTxt(ctx.site, out);
}

export function entryMarkdown(e: Pick<SeoEntry, 'subject' | 'resolved'>): string {
  return itemToMarkdown({
    title: e.subject.item.title,
    url: e.resolved.canonical,
    description: e.resolved.description,
    body: e.subject.item.body ?? null,
    fields: e.subject.item.fields,
    faq: e.subject.seo?.faq ?? null,
  });
}

export async function llmsFullTxt(organizationId: string): Promise<string> {
  const { ctx, sections } = await llmsEntries(organizationId);
  return buildLlmsFullTxt(ctx.site, sections.flatMap((s) => s.entries.map(entryMarkdown)));
}

// =============================================================================
// Audit
// =============================================================================

export type Severity = 'error' | 'warning' | 'info';

export interface AuditFinding {
  severity: Severity;
  code: string;
  message: string;
  item: {
    kind: SeoItemKind;
    type: string | null;
    slug: string | null;
    id: number | null;
    locale: string;
    title: string;
    url: string | null;
  } | null;
}

export interface AuditReport {
  summary: Record<Severity, number>;
  checked: number;
  findings: AuditFinding[];
}

export const TITLE_RECOMMENDED = 60;
export const DESCRIPTION_RECOMMENDED = 160;

function internalLinks(html: string, base: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)) {
    let href = m[1]!.trim();
    if (base && href.startsWith(base)) href = href.slice(base.length) || '/';
    if (!href.startsWith('/') || href.startsWith('//')) continue;
    if (/\.[a-z0-9]{2,5}$/i.test(href.split(/[?#]/)[0]!)) continue; // files
    out.push(normalizePath(href));
  }
  return out;
}

/**
 * Findings across the environment. `production` says whether the environment
 * is production (the API can't know); noindex there is a problem.
 */
export async function auditSeo(organizationId: string, options: { production?: boolean } = {}): Promise<AuditReport> {
  const { ctx, entries } = await collectEntries(organizationId, false);
  // Spec 070: an item with a generated share card has a sharing image
  const carded = new Set(
    (await prisma.shareCard.findMany({ where: { organizationId, status: 'ready' }, select: { kind: true, resourceId: true, locale: true } })).map(
      (c) => `${c.kind}:${c.resourceId}:${c.locale}`
    )
  );
  const hasCard = (e: SeoEntry): boolean => e.published && !e.resolved.robots.startsWith('noindex') && carded.has(`${e.kind}:${e.resourceId}:${e.locale}`);
  const findings: AuditFinding[] = [];
  const ref = (e: SeoEntry): AuditFinding['item'] => ({
    kind: e.kind,
    type: e.subject.item.type ?? null,
    slug: e.subject.item.slug,
    id: e.subject.item.id ?? null,
    locale: e.locale,
    title: e.subject.item.title,
    url: e.resolved.url,
  });
  const add = (severity: Severity, code: string, message: string, e: SeoEntry | null) =>
    findings.push({ severity, code, message, item: e ? ref(e) : null });

  if (options.production && ctx.site.noindex) {
    add('error', 'site_noindex_in_production', 'The whole site is set to noindex in production; search engines will drop it.', null);
  }
  if (!ctx.site.base_url) add('warning', 'missing_base_url', 'Site settings have no base URL, so canonical URLs, sitemaps and JSON-LD use relative paths.', null);

  // Only items that have a public URL are pages on the site
  const pageLike = entries.filter((e) => e.resolved.url);

  const dupes = (key: (e: SeoEntry) => string | null) => {
    const map = new Map<string, SeoEntry[]>();
    for (const e of pageLike) {
      const k = key(e);
      if (k) map.set(`${e.locale}\u0000${k.toLowerCase()}`, [...(map.get(`${e.locale}\u0000${k.toLowerCase()}`) ?? []), e]);
    }
    return new Set([...map.values()].filter((l) => l.length > 1).flat());
  };
  const dupTitles = dupes((e) => e.resolved.title);
  const dupDescriptions = dupes((e) => e.resolved.description);

  const base = baseUrl(ctx);
  const knownPaths = new Set(pageLike.map((e) => normalizePath(e.resolved.url!.slice(base.length) || '/')));
  const redirects = await prisma.redirect.findMany({ where: { organizationId, isActive: true } });
  const linkedPaths = new Set<string>();

  for (const e of pageLike) {
    const r = e.resolved;
    const s = e.subject.seo ?? {};
    if (!r.title.trim()) add('error', 'missing_title', 'No title.', e);
    else if (r.title.length > TITLE_RECOMMENDED) add('warning', 'title_too_long', `Title is ${r.title.length} characters; search results show about ${TITLE_RECOMMENDED}.`, e);
    if (dupTitles.has(e)) add('warning', 'duplicate_title', `Title "${r.title}" is used by more than one item.`, e);

    if (!r.description) add('error', 'missing_description', 'No meta description, and nothing to derive one from.', e);
    else {
      if (!s.description && !(e.kind === 'post' && e.subject.item.summary)) add('info', 'derived_description', 'Meta description is taken from the content; consider writing one.', e);
      if (r.description.length > DESCRIPTION_RECOMMENDED) add('warning', 'description_too_long', `Description is ${r.description.length} characters; search results show about ${DESCRIPTION_RECOMMENDED}.`, e);
    }
    if (r.description && dupDescriptions.has(e)) add('warning', 'duplicate_description', 'Description is used by more than one item.', e);

    if (!r.open_graph.image && !hasCard(e)) add('warning', 'missing_og_image', 'No sharing image (and no site default).', e);
    else if (!r.open_graph.image_alt && r.open_graph.image !== ctx.site.default_og_image) add('warning', 'missing_image_alt', 'Sharing image has no alt text.', e);
    if (e.kind === 'post' && e.subject.item.featured_image && !e.subject.item.featured_image_alt) {
      add('warning', 'missing_image_alt', 'Featured image has no alt text.', e);
    }
    for (const m of e.content.matchAll(/<img\b[^>]*>/gi)) {
      if (!/\balt\s*=\s*["'][^"']+["']/i.test(m[0])) {
        add('warning', 'missing_image_alt', 'An image in the content has no alt text.', e);
        break;
      }
    }

    if (options.production && s.noindex) add('warning', 'noindex_in_production', 'This item is set to noindex in production.', e);
    const jsonLdProblems = r.json_ld.flatMap((node) => validateJsonLd(node));
    if (jsonLdProblems.length) add('warning', 'invalid_structured_data', `Structured data is incomplete: ${jsonLdProblems.join('; ')}.`, e);
    if (e.published && !r.answer && (e.subject.seo?.faq?.length ?? 0) === 0) {
      add('info', 'missing_answer', 'No answer summary for answer engines.', e);
    }

    for (const link of internalLinks(e.content, base)) {
      linkedPaths.add(link);
      if (!knownPaths.has(link) && !matchRedirect(redirects, link)) {
        add('warning', 'broken_internal_link', `Links to ${link}, which matches no content or redirect.`, e);
      }
    }
  }

  for (const e of pageLike) {
    if (e.kind !== 'page' || !e.published) continue;
    const path = normalizePath(e.resolved.url!.slice(base.length) || '/');
    if (path === '/' || path === `/${e.locale}`) continue;
    if (!linkedPaths.has(path)) add('info', 'orphan_page', 'No other content links to this page.', e);
  }

  const summary: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };
  findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
  return { summary, checked: pageLike.length, findings };
}

