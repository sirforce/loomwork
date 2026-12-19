/**
 * Importing a site from a blog export file (spec 074).
 *
 * Upload: the file is read as a stream and turned into prepared rows (`ContentImportItem`), with a report of
 * what would happen. Nothing touches content. Start: a job works through the rows, through the same services the
 * API's own writes use (so input is checked and hooks fire). Cancel stops after the item in hand.
 */
import { randomUUID } from 'node:crypto';
import { Prisma, type ContentImport, type ContentImportItem } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { readStoredActor, storedActor, actorView, type Actor } from '../../shared/actor/index.js';
import { runWithHookActor } from '../../shared/hooks/context.js';
import { recordAuditEvent } from '../../shared/audit/index.js';
import { OutboundRequestError, outboundRequest } from '../../shared/net/index.js';
import { PostsService } from '../posts/posts.service.js';
import { PagesService } from '../pages/pages.service.js';
import { MediaService } from '../media/media.service.js';
import { maxBytesForFilename } from '../media/content-type.js';
import { loadSeoContext } from '../seo/site.service.js';
import { itemPath, typeConfigFor } from '../seo/resolve-seo.js';
import { emitContentEvent } from '../webhooks/content-events.js';
import { BlogExportError, parseBlogExport, type ParsedAuthor, type ParsedItem, type ParseLimits } from './parse.js';
import { importedHtml, mediaKey, plainText, rewriteMediaUrls } from './html.js';
import { authorNames, importRef, itemSlug, oldPath, onSourceHost, pagePaths, sourceHost, targetStatus, toSlug, validEmail, type ImportStatusChoice } from './plan.js';

export const MAX_BODY = 100_000;
export const MAX_MEDIA = 5000;
/** All the files of one import together */
export const MAX_MEDIA_BYTES = 2 * 1024 * 1024 * 1024;
/** Imports uploaded and not started, per environment: each can hold up to the whole file's content */
export const MAX_WAITING = 5;
const LIST_CAP = 200;
const BATCH = 200;
const UNSTARTED_DAYS = 7;
const QUIET_MS = 10 * 60_000;
const FINISHED_DAYS = 30;

type Kind = 'author' | 'category' | 'tag' | 'media' | 'post' | 'page';
const KINDS: Kind[] = ['author', 'category', 'tag', 'media', 'post', 'page'];
const BASE: Record<Kind, number> = { author: 0, category: 1_000_000, tag: 2_000_000, media: 3_000_000, post: 4_000_000, page: 5_000_000 };

interface AuthorPayload { login: string; email: string | null; first_name: string; last_name: string; slug: string }
interface TermPayload { slug: string; name: string }
interface MediaPayload { url: string; alt: string | null }
interface ContentPayload {
  title: string;
  slug: string;
  body: string;
  summary: string;
  source_status: string;
  has_password: boolean;
  date: string | null;
  creator: string;
  categories: string[];
  tags: string[];
  thumbnail_id: string | null;
  old_path: string | null;
  parent: string | null;
}

export interface ImportReport {
  site: { title: string; host: string };
  counts: { posts: number; pages: number; media: number; authors: number; categories: number; tags: number };
  skipped: { comments: number; trashed: number; other_types: Record<string, number>; media_on_other_hosts: number; media_over_limit: number; cannot_import: number };
  statuses: Record<string, number>;
  with_password: number;
  authors: Array<{ login: string; name: string; email: string | null; posts: number; match: { slug: string; name: string } | null }>;
  already_imported: number;
  slug_conflicts: { count: number; first: Array<{ type: 'post' | 'page'; title: string; slug: string; becomes: string }> };
  shortcodes: Record<string, number>;
  captions_converted: number;
  embeds_removed: number;
  media: { to_fetch: number; other_hosts: string[] };
  redirects: { to_create: number; without_a_path: number; address_in_use: number; first: Array<{ from: string; to: string }> };
  problems: { count: number; first: Array<{ type: string; source_id: string; title: string; reason: string }> };
}

export interface ImportOptions {
  status: ImportStatusChoice;
  /** Login → the slug of an existing author to use, or null to add the author as a new one. A login left out is matched by email, then slug, else created. */
  authors: Record<string, string | null>;
  media: boolean;
  redirects: boolean;
}

export interface ImportView {
  id: string;
  source: string;
  status: string;
  file_name: string | null;
  file_bytes: number;
  site: { title: string | null; host: string };
  report: ImportReport;
  options: ImportOptions | null;
  progress: { total: number; processed: number; percent: number; created: number; updated: number; skipped: number; failed: number; redirects: number };
  error: string | null;
  created_by: ReturnType<typeof actorView>;
  started_by: ReturnType<typeof actorView> | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

type Log = { error: (...args: unknown[]) => void; warn?: (...args: unknown[]) => void };

// Test seam, as for bulk operations: tests capture the id and run the job themselves
let enqueue: (importId: string) => Promise<unknown> = async (importId) => {
  const { queueContentImport } = await import('../../jobs/content-import/index.js');
  return queueContentImport(importId);
};
export function setImportEnqueue(fn: typeof enqueue): void {
  enqueue = fn;
}

const posts = new PostsService();
const pages = new PagesService();
const media = new MediaService();

const json = (value: unknown) => value as Prisma.InputJsonValue;
const emptyReport = (title: string, host: string): ImportReport => ({
  site: { title, host },
  counts: { posts: 0, pages: 0, media: 0, authors: 0, categories: 0, tags: 0 },
  skipped: { comments: 0, trashed: 0, other_types: {}, media_on_other_hosts: 0, media_over_limit: 0, cannot_import: 0 },
  statuses: {},
  with_password: 0,
  authors: [],
  already_imported: 0,
  slug_conflicts: { count: 0, first: [] },
  shortcodes: {},
  captions_converted: 0,
  embeds_removed: 0,
  media: { to_fetch: 0, other_hosts: [] },
  redirects: { to_create: 0, without_a_path: 0, address_in_use: 0, first: [] },
  problems: { count: 0, first: [] },
});

function view(row: ContentImport): ImportView {
  const total = row.totalItems;
  return {
    id: row.id,
    source: row.source,
    status: row.status.toLowerCase(),
    file_name: row.fileName,
    file_bytes: row.fileBytes,
    site: { title: row.sourceTitle, host: row.sourceHost },
    report: row.report as unknown as ImportReport,
    options: (row.options as unknown as ImportOptions | null) ?? null,
    progress: {
      total,
      processed: row.processedItems,
      percent: total > 0 ? Math.min(100, Math.floor((row.processedItems / total) * 100)) : row.status === 'COMPLETED' ? 100 : 0,
      created: row.createdCount,
      updated: row.updatedCount,
      skipped: row.skippedCount,
      failed: row.failedCount,
      redirects: row.redirectCount,
    },
    error: row.errorMessage,
    created_by: actorView(row.createdBy),
    started_by: row.startedBy ? actorView(row.startedBy) : null,
    created_at: row.createdAt.toISOString(),
    started_at: row.startedAt?.toISOString() ?? null,
    completed_at: row.completedAt?.toISOString() ?? null,
  };
}

const itemView = (row: ContentImportItem) => ({
  id: row.id,
  kind: row.kind,
  source_id: row.sourceId,
  title: row.title,
  // (`working` and `retry` are how the job keeps two runs off one row; to a reader the item is still to do)
  status: row.status === 'working' || row.status === 'retry' ? 'pending' : row.status,
  action: row.action,
  message: row.message,
  result: (row.result as Record<string, unknown> | null) ?? null,
});

/** A slug that is free: `slug`, else `slug-2`, `slug-3`, … */
function freeSlug(wanted: string, taken: (slug: string) => boolean): string {
  if (!taken(wanted)) return wanted;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${wanted.slice(0, 95)}-${n}`;
    if (!taken(candidate)) return candidate;
  }
  return `${wanted.slice(0, 80)}-${Date.now().toString(36)}`;
}

/** What went wrong with one item, in words for the report. Anything unexpected is logged, not shown. */
function reasonOf(error: unknown, log: Log, what: string): string {
  if (error instanceof ApiError) return error.message.slice(0, 500);
  log.error({ err: error, what }, 'An item could not be imported');
  return 'This item could not be imported';
}

export class ImportsService {
  // -------------------------------------------------------------------------------------------------------------
  // Upload: the file to prepared rows and a report

  async createFromStream(organizationId: string, actor: Actor, stream: AsyncIterable<Uint8Array | string>, file: { name?: string | undefined } = {}, limits: Partial<ParseLimits> = {}): Promise<ImportView> {
    const waiting = await prisma.contentImport.count({ where: { organizationId, status: 'READY' } });
    if (waiting >= MAX_WAITING) throw new ApiError({ status: 409, code: 'CONFLICT', message: `There are ${waiting} imports here that were uploaded and never started. Start or discard one first.` });
    // Held as failed until the whole file has been read: a half-read file is never something to start
    const row = await prisma.contentImport.create({
      data: { organizationId, status: 'FAILED', errorMessage: 'The upload did not finish', fileName: file.name?.slice(0, 255) ?? null, sourceHost: '', report: {}, createdBy: json(storedActor(actor)) },
    });
    try {
      return await this.read(row.id, organizationId, stream, limits);
    } catch (error) {
      await prisma.contentImport.delete({ where: { id: row.id } }).catch(() => {});
      if (error instanceof BlogExportError) {
        throw new ApiError({ status: error.code === 'TOO_LARGE' ? 413 : 422, code: `IMPORT_${error.code}`, message: error.message, ...(error.line !== undefined && { details: { line: error.line } }) });
      }
      throw error;
    }
  }

  private async read(importId: string, organizationId: string, stream: AsyncIterable<Uint8Array | string>, limits: Partial<ParseLimits>): Promise<ImportView> {
    let host: string | null = null;
    let report = emptyReport('', '');
    const authors: ParsedAuthor[] = [];
    const postsBy = new Map<string, number>();
    const otherHosts = new Set<string>();
    const seq: Record<Kind, number> = { author: 0, category: 0, tag: 0, media: 0, post: 0, page: 0 };
    const seenTerms = new Set<string>();
    let buffer: Prisma.ContentImportItemCreateManyInput[] = [];

    const flush = async () => {
      if (!buffer.length) return;
      const rows = buffer;
      buffer = [];
      await prisma.contentImportItem.createMany({ data: rows, skipDuplicates: true });
    };
    const add = async (kind: Kind, sourceId: string, title: string, payload: unknown, skipped?: string) => {
      buffer.push({ importId, kind, sourceId: sourceId.slice(0, 200), seq: BASE[kind] + ++seq[kind], title: title.slice(0, 255), payload: json(payload), ...(skipped && { status: 'skipped', message: skipped }) });
      if (buffer.length >= BATCH) await flush();
    };
    const problem = (type: string, item: ParsedItem, title: string, reason: string) => {
      report.problems.count++;
      report.skipped.cannot_import++;
      if (report.problems.first.length < LIST_CAP) report.problems.first.push({ type, source_id: item.source_id.slice(0, 40), title: title.slice(0, 120), reason });
    };
    const term = async (kind: 'category' | 'tag', rawSlug: string, rawName: string): Promise<string | null> => {
      const slug = toSlug(rawSlug);
      if (!slug) return null;
      if (!seenTerms.has(`${kind}:${slug}`)) {
        seenTerms.add(`${kind}:${slug}`);
        const name = plainText(rawName, 100) || slug;
        report.counts[kind === 'category' ? 'categories' : 'tags']++;
        await add(kind, slug, name, { slug, name } satisfies TermPayload);
      }
      return slug;
    };

    const summary = await parseBlogExport(stream, {
      site: (site) => {
        host = sourceHost(site.base_url, site.link);
        if (!host) throw new BlogExportError('NOT_AN_EXPORT', 'This export does not say which site it is from (its <link>), so its files and old addresses cannot be told from anyone else\'s.');
        report = emptyReport(plainText(site.title, 200), host);
      },
      author: (author) => {
        if (authors.length < 5000) authors.push(author);
      },
      term: async (t) => {
        await term(t.kind, t.slug, t.name);
      },
      item: async (item) => {
        if (!host) return;
        report.skipped.comments += item.comments;
        const id = item.source_id.trim();
        if (!/^[\w.-]{1,100}$/.test(id)) return void (report.skipped.other_types['(no id)'] = (report.skipped.other_types['(no id)'] ?? 0) + 1);

        if (item.type === 'attachment') {
          const url = item.attachment_url ?? '';
          const title = plainText(item.title, 200) || id;
          if (!onSourceHost(url, host)) {
            report.skipped.media_on_other_hosts++;
            try {
              if (otherHosts.size < 20) otherHosts.add(new URL(url).hostname.slice(0, 100));
            } catch {
              // Not an address at all
            }
            return add('media', id, title, { url: '', alt: null } satisfies MediaPayload, 'The file is on another host than the site, so it is not fetched');
          }
          if (report.counts.media >= MAX_MEDIA) {
            report.skipped.media_over_limit++;
            return add('media', id, title, { url: '', alt: null } satisfies MediaPayload, `An import fetches at most ${MAX_MEDIA.toLocaleString('en-US')} files`);
          }
          report.counts.media++;
          return add('media', id, title, { url, alt: item.alt ? plainText(item.alt, 300) : null } satisfies MediaPayload);
        }

        if (item.type !== 'post' && item.type !== 'page') {
          const type = toSlug(item.type, 40) || '(none)';
          return void (report.skipped.other_types[type] = (report.skipped.other_types[type] ?? 0) + 1);
        }
        if (item.status === 'trash' || item.status === 'auto-draft') return void report.skipped.trashed++;

        const title = plainText(item.title) || '(untitled)';
        if (item.oversized.includes('content:encoded')) return problem(item.type, item, title, 'Its text is larger than an import reads (2 MB)');
        const content = importedHtml(item.content);
        if (content.html.length > MAX_BODY) return problem(item.type, item, title, `Its text is ${content.html.length.toLocaleString('en-US')} characters; the most a post or page holds is ${MAX_BODY.toLocaleString('en-US')}`);

        for (const [name, n] of Object.entries(content.shortcodes.left)) report.shortcodes[name] = (report.shortcodes[name] ?? 0) + n;
        report.captions_converted += content.shortcodes.captions;
        report.embeds_removed += content.embeds;
        report.statuses[toSlug(item.status, 30) || 'none'] = (report.statuses[toSlug(item.status, 30) || 'none'] ?? 0) + 1;
        if (item.has_password) report.with_password++;

        const categories: string[] = [];
        const tags: string[] = [];
        if (item.type === 'post') {
          for (const c of item.categories.slice(0, 50)) {
            const slug = await term('category', c.slug, c.name);
            if (slug) categories.push(slug);
          }
          for (const t of item.tags.slice(0, 100)) {
            const slug = await term('tag', t.slug, t.name);
            if (slug) tags.push(slug);
          }
          postsBy.set(item.creator, (postsBy.get(item.creator) ?? 0) + 1);
        }
        const path = oldPath(item.link, host);
        if (!path) report.redirects.without_a_path++;
        const payload: ContentPayload = {
          title,
          slug: itemSlug(item, title),
          body: content.html,
          summary: plainText(item.excerpt, 500),
          source_status: toSlug(item.status, 30),
          has_password: item.has_password,
          date: item.date,
          creator: item.creator.slice(0, 100),
          categories,
          tags,
          thumbnail_id: item.thumbnail_id,
          old_path: path,
          parent: item.parent,
        };
        report.counts[item.type === 'post' ? 'posts' : 'pages']++;
        await add(item.type, id, title, payload);
      },
    }, limits);
    await flush();
    if (!host) throw new BlogExportError('NOT_AN_EXPORT', 'This export holds nothing that can be imported.');
    report.media.other_hosts = [...otherHosts].sort();
    report.media.to_fetch = report.counts.media;

    await this.planAuthors(importId, organizationId, authors, postsBy, report);
    await this.planPages(importId);
    await this.planSlugs(importId, organizationId, host, report);

    const total = await prisma.contentImportItem.count({ where: { importId, status: 'pending' } });
    const row = await prisma.contentImport.update({
      where: { id: importId },
      data: { status: 'READY', errorMessage: null, sourceHost: host, sourceTitle: report.site.title || null, fileBytes: summary.bytes, report: json(report), totalItems: total },
    });
    return view(row);
  }

  /** Authors that wrote something, each with the existing author it would be matched to */
  private async planAuthors(importId: string, organizationId: string, authors: ParsedAuthor[], postsBy: Map<string, number>, report: ImportReport): Promise<void> {
    const known = new Map(authors.map((a) => [a.login, a]));
    // A post can name a login the export does not list (a deleted user)
    for (const login of postsBy.keys()) if (login && !known.has(login)) known.set(login, { login, email: '', display_name: login, first_name: '', last_name: '' });
    const taken = new Set<string>();
    let n = 0;
    for (const author of known.values()) {
      const written = postsBy.get(author.login) ?? 0;
      if (written === 0) continue;
      // Names are text before they are taken apart: markup in a display name must not become a first and a last name
      const names = authorNames({ login: author.login, first_name: plainText(author.first_name, 100), last_name: plainText(author.last_name, 100), display_name: plainText(author.display_name, 200) });
      const email = validEmail(author.email);
      const slug = freeSlug(toSlug(author.login) || toSlug(`${names.first} ${names.last}`) || 'author', (s) => taken.has(s));
      taken.add(slug);
      const match =
        (email ? await prisma.author.findFirst({ where: { organizationId, email: { equals: email, mode: 'insensitive' } } }) : null) ??
        (await prisma.author.findFirst({ where: { organizationId, slug } }));
      const first = plainText(names.first, 100) || 'Author';
      const last = plainText(names.last, 100);
      report.counts.authors++;
      if (report.authors.length < LIST_CAP) {
        report.authors.push({ login: author.login.slice(0, 100), name: `${first} ${last}`.trim(), email, posts: written, match: match ? { slug: match.slug, name: `${match.firstName} ${match.lastName}`.trim() } : null });
      }
      await prisma.contentImportItem.create({
        data: { importId, kind: 'author', sourceId: author.login.slice(0, 200), seq: BASE.author + ++n, title: `${first} ${last}`.trim(), payload: json({ login: author.login, email, first_name: first, last_name: last, slug } satisfies AuthorPayload) },
      });
    }
  }

  /** A page's slug is its path: `about` / `team` → `about-team`. Parents are worked before children. */
  private async planPages(importId: string): Promise<void> {
    const rows = await prisma.contentImportItem.findMany({ where: { importId, kind: 'page', status: 'pending' }, select: { id: true, sourceId: true, payload: true } });
    if (!rows.length) return;
    const paths = pagePaths(rows.map((r) => ({ source_id: r.sourceId, parent: (r.payload as unknown as ContentPayload).parent, slug: (r.payload as unknown as ContentPayload).slug })));
    for (const row of rows) {
      const chain = paths.get(row.sourceId) ?? [];
      if (chain.length <= 1) continue;
      const payload = row.payload as unknown as ContentPayload;
      await prisma.contentImportItem.update({ where: { id: row.id }, data: { seq: { increment: chain.length * 100_000 }, payload: json({ ...payload, slug: toSlug(chain.join('-')) || payload.slug }) } });
    }
  }

  /** Which items were imported before (they will be updated), and which slugs are taken by other content */
  private async planSlugs(importId: string, organizationId: string, host: string, report: ImportReport): Promise<void> {
    const site = await loadSeoContext(organizationId);
    const postPattern = typeConfigFor('post', null, site.site).url_pattern ?? '/blog/{slug}';
    for (const kind of ['post', 'page'] as const) {
      const used = new Set<string>();
      let cursor: string | undefined;
      for (;;) {
        const rows: Array<{ id: string; sourceId: string; title: string | null; payload: Prisma.JsonValue }> = await prisma.contentImportItem.findMany({
          where: { importId, kind, status: 'pending' }, orderBy: { id: 'asc' }, take: 500, ...(cursor && { cursor: { id: cursor }, skip: 1 }), select: { id: true, sourceId: true, title: true, payload: true },
        });
        if (!rows.length) break;
        cursor = rows[rows.length - 1]!.id;
        const refs = rows.map((r) => importRef(host, r.sourceId));
        const slugs = rows.map((r) => (r.payload as unknown as ContentPayload).slug);
        const candidates = [...new Set(slugs.flatMap((s) => [s, ...Array.from({ length: 5 }, (_x, i) => `${s.slice(0, 95)}-${i + 2}`)]))];
        const where = { organizationId, deletedAt: null, OR: [{ importRef: { in: refs } }, { slug: { in: candidates } }] };
        const existing: Array<{ slug: string; importRef: string | null }> = kind === 'post' ? await prisma.post.findMany({ where, select: { slug: true, importRef: true } }) : await prisma.page.findMany({ where, select: { slug: true, importRef: true } });
        const byRef = new Map(existing.filter((e) => e.importRef).map((e) => [e.importRef!, e.slug]));
        const takenByOthers = new Set(existing.filter((e) => !e.importRef || !refs.includes(e.importRef)).map((e) => e.slug));
        const wanted: Array<{ from: string; to: string }> = [];
        for (const row of rows) {
          const payload = row.payload as unknown as ContentPayload;
          const before = byRef.get(importRef(host, row.sourceId));
          let slug: string;
          if (before) {
            // Imported before: it keeps the slug it has here
            report.already_imported++;
            slug = before;
          } else {
            slug = freeSlug(payload.slug, (s) => takenByOthers.has(s) || used.has(s));
            if (slug !== payload.slug) {
              report.slug_conflicts.count++;
              if (report.slug_conflicts.first.length < LIST_CAP) report.slug_conflicts.first.push({ type: kind, title: (row.title ?? '').slice(0, 120), slug: payload.slug, becomes: slug });
            }
          }
          used.add(slug);
          const target = kind === 'post' ? itemPath(postPattern, { kind: 'post', slug, title: payload.title, fields: {} }, site.defaultLocale, site.defaultLocale) : `/${slug}`;
          if (payload.old_path && payload.old_path !== target) wanted.push({ from: payload.old_path, to: target });
          if (slug !== payload.slug) await prisma.contentImportItem.update({ where: { id: row.id }, data: { payload: json({ ...payload, slug }) } });
        }
        // An old address that is the address of something else here, or already redirects elsewhere, is left alone
        const inUse = await this.addressesInUse(organizationId, wanted, postPattern, site.defaultLocale);
        for (const w of wanted) {
          if (inUse.has(w.from)) report.redirects.address_in_use++;
          else {
            report.redirects.to_create++;
            if (report.redirects.first.length < LIST_CAP) report.redirects.first.push(w);
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Reading

  private async load(organizationId: string, id: string): Promise<ContentImport> {
    const row = await prisma.contentImport.findFirst({ where: { id, organizationId } });
    if (!row) throw ApiError.notFound('Import');
    return row;
  }

  async get(organizationId: string, id: string): Promise<ImportView> {
    return view(await this.load(organizationId, id));
  }

  async list(organizationId: string, page: number, pageSize: number): Promise<{ data: ImportView[]; count: number }> {
    const where = { organizationId };
    const [rows, count] = await Promise.all([
      prisma.contentImport.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize }),
      prisma.contentImport.count({ where }),
    ]);
    return { data: rows.map(view), count };
  }

  async items(organizationId: string, id: string, filter: { kind?: string | undefined; status?: string | undefined; page: number; pageSize: number }) {
    await this.load(organizationId, id);
    const where = { importId: id, ...(filter.kind && { kind: filter.kind }), ...(filter.status && { status: filter.status === 'pending' ? { in: ['pending', 'working', 'retry'] } : filter.status }) };
    const [rows, count] = await Promise.all([
      prisma.contentImportItem.findMany({ where, orderBy: { seq: 'asc' }, skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }),
      prisma.contentImportItem.count({ where }),
    ]);
    return { data: rows.map(itemView), count };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Start, cancel, delete

  async start(organizationId: string, id: string, actor: Actor, options: ImportOptions): Promise<ImportView> {
    const row = await this.load(organizationId, id);
    // An author mapping must name authors that exist here
    const wanted = [...new Set(Object.values(options.authors).filter((slug): slug is string => slug !== null))];
    if (wanted.length) {
      const found = new Set((await prisma.author.findMany({ where: { organizationId, slug: { in: wanted } }, select: { slug: true } })).map((a) => a.slug));
      const missing = wanted.filter((slug) => !found.has(slug));
      if (missing.length) throw ApiError.validationError({ authors: [`No author here has the slug ${missing.slice(0, 5).map((s) => `"${s}"`).join(', ')}`] });
    }
    // Only one start wins. An import that was cancelled, or stopped unexpectedly, can be started again and
    // carries on; one whose upload never finished has nothing to start.
    const { count } = await prisma.contentImport.updateMany({
      where: { id: row.id, organizationId, sourceHost: { not: '' }, status: { in: ['READY', 'CANCELLED', 'FAILED'] } },
      data: { status: 'QUEUED', options: json(options), startedBy: json(storedActor(actor)), errorMessage: null, completedAt: null, runnerId: null, heartbeatAt: null },
    });
    if (count !== 1) throw new ApiError({ status: 409, code: 'CONFLICT', message: row.status === 'COMPLETED' ? 'This import has finished. Upload the file again to import it again.' : 'This import has already been started.' });
    try {
      await Promise.race([enqueue(row.id), new Promise((_r, reject) => setTimeout(() => reject(new Error('queue timeout')), 5000).unref())]);
    } catch {
      await prisma.contentImport.updateMany({ where: { id: row.id, status: 'QUEUED' }, data: { status: 'READY' } });
      throw new ApiError({ status: 503, code: 'QUEUE_UNAVAILABLE', message: 'The import could not be queued. Nothing was changed; try again in a moment.' });
    }
    return this.get(organizationId, id);
  }

  async cancel(organizationId: string, id: string): Promise<ImportView> {
    const row = await this.load(organizationId, id);
    const { count } = await prisma.contentImport.updateMany({ where: { id: row.id, status: { in: ['QUEUED', 'RUNNING'] } }, data: { status: 'CANCELLED', completedAt: new Date() } });
    if (count !== 1) throw new ApiError({ status: 409, code: 'CONFLICT', message: 'This import is not running.' });
    return this.get(organizationId, id);
  }

  async remove(organizationId: string, id: string): Promise<void> {
    const row = await this.load(organizationId, id);
    const { count } = await prisma.contentImport.deleteMany({ where: { id: row.id, status: { notIn: ['QUEUED', 'RUNNING'] } } });
    if (count !== 1) throw new ApiError({ status: 409, code: 'CONFLICT', message: 'This import is running. Cancel it first.' });
  }

  /** Out of retries: an import must not read "running" for ever */
  async abandon(id: string): Promise<void> {
    const { count } = await prisma.contentImport.updateMany({ where: { id, status: { in: ['QUEUED', 'RUNNING'] } }, data: { status: 'FAILED', errorMessage: 'The import stopped unexpectedly. Start it again to carry on.', completedAt: new Date(), runnerId: null } });
    const row = count === 1 ? await prisma.contentImport.findUnique({ where: { id } }) : null;
    if (row) this.record(row, 'import.failed', 'failure');
  }

  /**
   * Daily. An import still holds the content it read until it completes, so what is not going anywhere goes
   * soon: never started, cancelled or stopped after 7 days; a finished report after 30. An import that has said
   * nothing for a day while "running" is marked as stopped (it can be started again).
   */
  async purge(now = new Date()): Promise<{ deleted: number }> {
    const day = 24 * 3600_000;
    const stale = await prisma.contentImport.findMany({ where: { status: { in: ['QUEUED', 'RUNNING'] }, OR: [{ heartbeatAt: { lt: new Date(now.getTime() - day) } }, { heartbeatAt: null, createdAt: { lt: new Date(now.getTime() - day) } }] }, select: { id: true } });
    for (const { id } of stale) await this.abandon(id);
    const week = new Date(now.getTime() - UNSTARTED_DAYS * day);
    const { count } = await prisma.contentImport.deleteMany({
      where: {
        OR: [
          { status: { in: ['READY', 'FAILED'] }, startedAt: null, createdAt: { lt: week } },
          { status: { in: ['CANCELLED', 'FAILED'] }, completedAt: { lt: week } },
          { status: 'COMPLETED', completedAt: { lt: new Date(now.getTime() - FINISHED_DAYS * day) } },
        ],
      },
    });
    return { deleted: count };
  }

  // -------------------------------------------------------------------------------------------------------------
  // The job

  /**
   * One run works on an import at a time. A job can be delivered twice (a stalled worker, a retry): each run
   * takes the import under its own id and keeps saying it is alive; another delivery finds it busy and leaves
   * (the job asks again later), and takes over only when the first has been quiet for ten minutes. Rows the
   * quiet run had begun are then worked again, as retries.
   */
  private async claim(importId: string, runner: string, quietMs: number): Promise<ContentImport | 'busy' | null> {
    const { count } = await prisma.contentImport.updateMany({
      where: { id: importId, status: { in: ['QUEUED', 'RUNNING'] }, OR: [{ runnerId: null }, { heartbeatAt: null }, { heartbeatAt: { lt: new Date(Date.now() - quietMs) } }] },
      data: { status: 'RUNNING', runnerId: runner, heartbeatAt: new Date() },
    });
    const row = await prisma.contentImport.findUnique({ where: { id: importId } });
    if (count === 1 && row) {
      await prisma.contentImportItem.updateMany({ where: { importId, status: 'working' }, data: { status: 'retry' } });
      return row;
    }
    // Cancelled before it began, finished, deleted, or not wanted any more
    if (!row || (row.status !== 'QUEUED' && row.status !== 'RUNNING')) return null;
    return 'busy';
  }

  async run(importId: string, log: Log = console, quietMs = QUIET_MS): Promise<{ status: string; processed: number }> {
    const runner = randomUUID();
    const claimed = await this.claim(importId, runner, quietMs);
    if (claimed === 'busy') return { status: 'BUSY', processed: 0 };
    if (!claimed) {
      const now = await prisma.contentImport.findUnique({ where: { id: importId }, select: { status: true } });
      return { status: now?.status ?? 'GONE', processed: 0 };
    }
    let row = claimed;
    if (!row.startedAt) row = await prisma.contentImport.update({ where: { id: importId }, data: { startedAt: new Date() } });
    try {
      return await this.runClaimed(row, runner, log);
    } catch (error) {
      // Something outside any one item (the database, the site settings): the import is not left "running"
      log.error({ err: error, importId }, 'An import stopped unexpectedly');
      const { count } = await prisma.contentImport.updateMany({ where: { id: importId, status: 'RUNNING', runnerId: runner }, data: { status: 'FAILED', errorMessage: 'The import stopped unexpectedly. Start it again to carry on.', completedAt: new Date(), runnerId: null } });
      const now = await prisma.contentImport.findUnique({ where: { id: importId } });
      if (count === 1 && now) this.record(now, 'import.failed', 'failure');
      return { status: now?.status ?? 'GONE', processed: 0 };
    }
  }

  private async runClaimed(row: ContentImport, runner: string, log: Log): Promise<{ status: string; processed: number }> {
    const importId = row.id;
    const organizationId = row.organizationId;
    const host = row.sourceHost;
    const chosen = (row.options as unknown as Partial<ImportOptions> | null) ?? {};
    const options: ImportOptions = { status: chosen.status ?? 'draft', authors: chosen.authors ?? {}, media: chosen.media ?? true, redirects: chosen.redirects ?? true };
    const by = readStoredActor(row.startedBy ?? row.createdBy);
    // Whoever started it is who the hooks see. (Starting needs Admin; the role here is what content writes need.)
    const actor: Actor = by.type === 'admin_user' ? { type: 'admin_user', id: by.id, email: by.email, role: 'ADMIN' } : by;
    const site = await loadSeoContext(organizationId);
    const postPattern = typeConfigFor('post', null, site.site).url_pattern ?? '/blog/{slug}';

    // What earlier rows became (also from a run that was cancelled and is carried on)
    const authorSlug = new Map<string, string>();
    const moved = new Map<string, string>();
    const mediaUrl = new Map<string, string>();
    const mediaTotal = { bytes: 0 };
    for (const done of await prisma.contentImportItem.findMany({ where: { importId, kind: { in: ['author', 'media'] }, status: 'done' }, select: { kind: true, sourceId: true, result: true } })) {
      const result = (done.result ?? {}) as { slug?: string; url?: string; from?: string; bytes?: number };
      if (done.kind === 'author' && result.slug) authorSlug.set(done.sourceId, result.slug);
      if (done.kind === 'media' && result.url) {
        mediaUrl.set(done.sourceId, result.url);
        const key = result.from ? mediaKey(result.from) : null;
        if (key) moved.set(key, result.url);
        if (typeof result.bytes === 'number') mediaTotal.bytes += result.bytes;
      }
    }
    const beat = async () => {
      await prisma.contentImport.updateMany({ where: { id: importId, runnerId: runner }, data: { heartbeatAt: new Date() } });
    };

    let processed = row.processedItems;
    for (;;) {
      const batch = await prisma.contentImportItem.findMany({ where: { importId, status: { in: ['pending', 'retry'] } }, orderBy: { seq: 'asc' }, take: 50 });
      if (!batch.length) break;
      for (const item of batch) {
        // The row is taken before it is worked: two runs never work one row
        const taken = await prisma.contentImportItem.updateMany({ where: { id: item.id, status: item.status }, data: { status: 'working' } });
        if (taken.count !== 1) continue;
        let outcome: { status: 'done' | 'skipped' | 'failed'; action?: 'created' | 'updated'; message?: string; result?: Record<string, unknown>; redirect?: boolean };
        try {
          outcome = await runWithHookActor(actor, () => this.work(item, { organizationId, host, options, site, postPattern, authorSlug, moved, mediaUrl, log, retried: item.status === 'retry', startedAt: row.startedAt ?? row.createdAt, media: mediaTotal, beat }));
        } catch (error) {
          outcome = { status: 'failed', message: reasonOf(error, log, `${item.kind} ${item.sourceId}`) };
        }
        await prisma.contentImportItem.update({
          where: { id: item.id },
          data: { status: outcome.status, action: outcome.action ?? null, message: outcome.message ?? null, ...(outcome.result && { result: json(outcome.result) }) },
        });
        processed++;
        // The item is done and is counted, whatever happened meanwhile
        await prisma.contentImport.updateMany({
          where: { id: importId },
          data: {
            processedItems: { increment: 1 },
            ...(outcome.status === 'done' && outcome.action === 'created' && { createdCount: { increment: 1 } }),
            ...(outcome.status === 'done' && outcome.action === 'updated' && { updatedCount: { increment: 1 } }),
            ...(outcome.status === 'skipped' && { skippedCount: { increment: 1 } }),
            ...(outcome.status === 'failed' && { failedCount: { increment: 1 } }),
            ...(outcome.redirect && { redirectCount: { increment: 1 } }),
          },
        });
        // Still ours, and still wanted? A cancel in between wins, and the work stops here.
        const { count: still } = await prisma.contentImport.updateMany({ where: { id: importId, status: 'RUNNING', runnerId: runner }, data: { heartbeatAt: new Date() } });
        if (still === 0) {
          const now = await prisma.contentImport.findUnique({ where: { id: importId } });
          if (now?.status === 'CANCELLED') {
            await prisma.contentImport.updateMany({ where: { id: importId, runnerId: runner }, data: { runnerId: null } });
            this.record(now, 'import.cancelled', 'success');
          }
          return { status: now?.status ?? 'GONE', processed };
        }
      }
    }

    const done = await prisma.contentImport.updateMany({ where: { id: importId, status: 'RUNNING', runnerId: runner }, data: { status: 'COMPLETED', completedAt: new Date(), runnerId: null } });
    const final = await prisma.contentImport.findUnique({ where: { id: importId } });
    if (done.count === 1) {
      // The content of the rows is not needed any more: what stays is the report
      await prisma.contentImportItem.updateMany({ where: { importId }, data: { payload: Prisma.DbNull } });
      if (final) this.record(final, 'import.completed', final.failedCount > 0 ? 'failure' : 'success');
    }
    return { status: final?.status ?? 'GONE', processed };
  }

  private record(row: ContentImport, action: string, outcome: 'success' | 'failure'): void {
    const by = readStoredActor(row.startedBy ?? row.createdBy);
    recordAuditEvent({
      organizationId: row.organizationId,
      actorType: 'system',
      actorLabel: 'import',
      action,
      outcome,
      resourceType: 'content_import',
      resourceId: row.id,
      resourceName: row.sourceHost,
      // Counts and who started it; never content
      metadata: { source: row.source, total: row.totalItems, processed: row.processedItems, created: row.createdCount, updated: row.updatedCount, skipped: row.skippedCount, failed: row.failedCount, redirects: row.redirectCount, started_by: by.id, started_by_type: by.type },
    });
  }

  private async work(
    item: ContentImportItem,
    ctx: {
      organizationId: string; host: string; options: ImportOptions; site: Awaited<ReturnType<typeof loadSeoContext>>; postPattern: string;
      authorSlug: Map<string, string>; moved: Map<string, string>; mediaUrl: Map<string, string>; log: Log;
      /** The row was begun by a run that did not finish it */
      retried: boolean; startedAt: Date; media: { bytes: number }; beat: () => Promise<void>;
    }
  ): Promise<{ status: 'done' | 'skipped' | 'failed'; action?: 'created' | 'updated'; message?: string; result?: Record<string, unknown>; redirect?: boolean }> {
    const { organizationId, host, options } = ctx;
    if (!item.payload) return { status: 'failed', message: 'Nothing was kept of this item to import' };

    if (item.kind === 'author') {
      const a = item.payload as unknown as AuthorPayload;
      const mapped = options.authors[a.login];
      // null: the Admin chose "add as a new author", so nobody here is matched
      const existing =
        mapped === null
          ? null
          : ((mapped ? await prisma.author.findFirst({ where: { organizationId, slug: mapped } }) : null) ??
            (a.email ? await prisma.author.findFirst({ where: { organizationId, email: { equals: a.email, mode: 'insensitive' } } }) : null) ??
            (await prisma.author.findFirst({ where: { organizationId, slug: a.slug } })));
      if (existing) {
        ctx.authorSlug.set(a.login, existing.slug);
        return { status: 'done', action: 'updated', message: 'Matched to an author that was here', result: { slug: existing.slug } };
      }
      // A slug that is taken (the Admin asked for a new author beside one of the same name) gets a number
      const takenSlugs = new Set((await prisma.author.findMany({ where: { organizationId, slug: { startsWith: a.slug } }, select: { slug: true } })).map((x) => x.slug));
      const created = await prisma.author.create({ data: { organizationId, slug: freeSlug(a.slug, (x) => takenSlugs.has(x)), firstName: a.first_name, lastName: a.last_name, email: a.email } });
      ctx.authorSlug.set(a.login, created.slug);
      return { status: 'done', action: 'created', result: { slug: created.slug } };
    }

    if (item.kind === 'category' || item.kind === 'tag') {
      const t = item.payload as unknown as TermPayload;
      const where = { slug_organizationId: { slug: t.slug, organizationId } };
      const existing = item.kind === 'category' ? await prisma.category.findUnique({ where }) : await prisma.tag.findUnique({ where });
      if (existing) return { status: 'done', action: 'updated', message: 'Was here already', result: { slug: t.slug } };
      if (item.kind === 'category') await prisma.category.create({ data: { organizationId, slug: t.slug, name: t.name } });
      else await prisma.tag.create({ data: { organizationId, slug: t.slug, name: t.name } });
      return { status: 'done', action: 'created', result: { slug: t.slug } };
    }

    if (item.kind === 'media') {
      const m = item.payload as unknown as MediaPayload;
      if (!options.media) return { status: 'skipped', message: 'Media was not imported (your choice)' };
      const ref = importRef(host, item.sourceId);
      const before = await prisma.media.findFirst({ where: { organizationId, importRef: ref, deletedAt: null } });
      const key = mediaKey(m.url);
      if (before) {
        ctx.mediaUrl.set(item.sourceId, before.url);
        if (key) ctx.moved.set(key, before.url);
        return { status: 'done', action: 'updated', message: 'Was imported before', result: { url: before.url, from: m.url, ...(m.alt && { alt: m.alt }) } };
      }
      if (ctx.media.bytes >= MAX_MEDIA_BYTES) return { status: 'skipped', message: 'The files of one import may be 2 GB together; this one is past that. Import again later to fetch the rest' };
      // A fetch can take a while: say so first, so that nobody takes this run for dead
      await ctx.beat();
      const fetched = await fetchSourceFile(m.url, host);
      ctx.media.bytes += fetched.body.length;
      const stored = await media.uploadBuffer(organizationId, fetched.body, fetched.filename, { folder: 'imported' });
      await prisma.media.update({ where: { id: stored.id }, data: { importRef: ref } });
      ctx.mediaUrl.set(item.sourceId, stored.url);
      if (key) ctx.moved.set(key, stored.url);
      return { status: 'done', action: 'created', result: { url: stored.url, from: m.url, bytes: fetched.body.length, ...(m.alt && { alt: m.alt }) } };
    }

    const p = item.payload as unknown as ContentPayload;
    const ref = importRef(host, item.sourceId);
    const target = targetStatus({ status: p.source_status === 'publish' ? 'publish' : p.source_status, has_password: p.has_password }, options.status);
    const body = rewriteMediaUrls(p.body, ctx.moved, host).html;
    const image = p.thumbnail_id ? ctx.mediaUrl.get(p.thumbnail_id) : undefined;
    const publishedAt = target.status === 'published' && p.date ? new Date(p.date) : null;

    // A row that a run began and did not finish (the worker died): what it made, if it got that far, has the
    // planned slug, no reference yet, and was made since this import started. It is taken up, not made again.
    const begun = { organizationId, slug: p.slug, importRef: null, deletedAt: null, createdAt: { gte: ctx.startedAt } };

    if (item.kind === 'post') {
      const author = ctx.authorSlug.get(p.creator);
      if (!author) return { status: 'failed', message: p.creator ? `Its author (${plainText(p.creator, 60)}) was not imported` : 'It has no author' };
      let before = await prisma.post.findFirst({ where: { organizationId, importRef: ref, deletedAt: null } });
      let adopted = false;
      if (!before && ctx.retried) {
        before = await prisma.post.findFirst({ where: begun });
        if (before) {
          adopted = true;
          await prisma.post.update({ where: { id: before.id }, data: { importRef: ref, ...(publishedAt && { publishedAt }) } });
        }
      }
      const content = { title: p.title, body, summary: p.summary, ...(image && { featured_image: image }) };
      const fields = { ...content, author, categories: p.categories, tags: p.tags };
      let slug: string;
      let unchanged = false;
      if (before) {
        slug = before.slug;
        const live = before.status === 'PUBLISHED';
        const latest = await prisma.postVersion.findFirst({ where: { postId: before.id, locale: 'en' }, orderBy: { versionNumber: 'desc' } });
        unchanged = !!latest && latest.title === content.title && latest.body === content.body && (latest.summary ?? '') === content.summary && (!image || latest.featuredImage === image);
        // An update to something already published arrives as a draft on top of it, and leaves its author,
        // categories and tags (which are not part of a draft) as they are: nothing changes for visitors. When
        // nothing changed, nothing is written.
        if (live && !unchanged) await posts.update(organizationId, slug, { ...content, status: 'draft' });
        else if (!live) await posts.update(organizationId, slug, { ...fields, status: target.status });
      } else {
        slug = await this.createWithFreeSlug(p.slug, (s) => posts.create(organizationId, { ...fields, slug: s, status: target.status }));
        await prisma.post.updateMany({ where: { organizationId, slug, deletedAt: null, importRef: null }, data: { importRef: ref, ...(publishedAt && { publishedAt }) } });
      }
      if (adopted) before = null;
      await emitContentEvent(organizationId, 'post', { action: before ? 'updated' : 'created', status: target.status }, { slug }, ctx.log);
      const path = itemPath(ctx.postPattern, { kind: 'post', slug, title: p.title, fields: {} }, ctx.site.defaultLocale, ctx.site.defaultLocale);
      const redirect = await this.redirect(organizationId, options, p.old_path, path, ctx.postPattern, ctx.site.defaultLocale);
      const message = [unchanged ? 'Unchanged' : '', target.note ?? '', redirect.note ?? ''].filter(Boolean).join('. ');
      return { status: 'done', action: before ? 'updated' : 'created', ...(message && { message }), result: { slug, path, ...(!before && { status: target.status }) }, redirect: redirect.made };
    }

    // A page: a single page with a small set of fields
    let before = await prisma.page.findFirst({ where: { organizationId, importRef: ref, deletedAt: null } });
    let adopted = false;
    if (!before && ctx.retried) {
      before = await prisma.page.findFirst({ where: begun });
      if (before) {
        adopted = true;
        await prisma.page.update({ where: { id: before.id }, data: { importRef: ref, ...(publishedAt && { publishedAt }) } });
      }
    }
    const fields = { title: p.title, body, ...(p.summary && { summary: p.summary }), ...(image && { featured_image: image }) };
    let slug: string;
    let unchanged = false;
    if (before) {
      slug = before.slug;
      const live = before.status === 'PUBLISHED';
      const latest = await prisma.pageVersion.findFirst({ where: { pageId: before.id, locale: 'en' }, orderBy: { versionNumber: 'desc' } });
      const stored = (latest?.fields ?? {}) as Record<string, unknown>;
      unchanged = !!latest && Object.entries(fields).every(([k, v]) => stored[k] === v);
      if (!(live && unchanged)) await pages.update(organizationId, '*', slug, { fields, status: live ? 'draft' : target.status });
    } else {
      slug = await this.createWithFreeSlug(p.slug, (s) => pages.create(organizationId, { page_type: null, slug: s, status: target.status, fields }));
      await prisma.page.updateMany({ where: { organizationId, slug, deletedAt: null, importRef: null }, data: { importRef: ref, ...(publishedAt && { publishedAt }) } });
    }
    if (adopted) before = null;
    await emitContentEvent(organizationId, 'page', { action: before ? 'updated' : 'created', status: target.status }, { slug, page_type: '*' }, ctx.log);
    const path = `/${slug}`;
    const redirect = await this.redirect(organizationId, options, p.old_path, path, ctx.postPattern, ctx.site.defaultLocale);
    const message = [unchanged ? 'Unchanged' : '', target.note ?? '', redirect.note ?? ''].filter(Boolean).join('. ');
    return { status: 'done', action: before ? 'updated' : 'created', ...(message && { message }), result: { slug, path, ...(!before && { status: target.status }) }, redirect: redirect.made };
  }

  /** The planned slug was free when the report was made; if something took it since, the next free one */
  private async createWithFreeSlug(wanted: string, create: (slug: string) => Promise<void>): Promise<string> {
    let slug = wanted;
    for (let attempt = 2; ; attempt++) {
      try {
        await create(slug);
        return slug;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409 || attempt > 20) throw error;
        slug = `${wanted.slice(0, 95)}-${attempt}`;
      }
    }
  }

/**
   * Old addresses that must not be redirected: one that is the address of other content here (a redirect would
   * take that page over), and one that already redirects somewhere else (someone made that redirect).
   */
  private async addressesInUse(organizationId: string, wanted: Array<{ from: string; to: string }>, postPattern: string, defaultLocale: string): Promise<Set<string>> {
    const out = new Set<string>();
    const froms = [...new Set(wanted.map((w) => w.from))];
    if (!froms.length) return out;
    const existing = new Map((await prisma.redirect.findMany({ where: { organizationId, from: { in: froms } }, select: { from: true, to: true } })).map((r) => [r.from, r.to]));
    for (const w of wanted) {
      const to = existing.get(w.from);
      if (to !== undefined && to !== w.to) out.add(w.from);
    }
    // A single page lives at /<slug>; a post where the site's pattern puts it
    const pageSlugs = froms.filter((f) => /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f)).map((f) => f.slice(1));
    const postSlugs = new Map<string, string>();
    for (const f of froms) {
      const last = f.split('/').pop() ?? '';
      if (/^[a-z0-9-]{1,255}$/.test(last) && itemPath(postPattern, { kind: 'post', slug: last, title: '', fields: {} }, defaultLocale, defaultLocale) === f) postSlugs.set(last, f);
    }
    const [pagesThere, postsThere] = await Promise.all([
      pageSlugs.length ? prisma.page.findMany({ where: { organizationId, deletedAt: null, slug: { in: pageSlugs } }, select: { slug: true } }) : [],
      postSlugs.size ? prisma.post.findMany({ where: { organizationId, deletedAt: null, slug: { in: [...postSlugs.keys()] } }, select: { slug: true } }) : [],
    ]);
    for (const page of pagesThere) out.add(`/${page.slug}`);
    for (const post of postsThere) out.add(postSlugs.get(post.slug)!);
    return out;
  }

  /**
   * A redirect from an item's old address to its new one. Never over anything: not over a redirect that is
   * there, not from an address other content has. (Not `recordMove`, which re-points and deletes other
   * redirects: right for a rename, wrong for a file from elsewhere.)
   */
  private async redirect(organizationId: string, options: ImportOptions, from: string | null, to: string, postPattern: string, defaultLocale: string): Promise<{ made: boolean; note?: string }> {
    if (!options.redirects || !from || from === to || from === '/') return { made: false };
    if ((await this.addressesInUse(organizationId, [{ from, to }], postPattern, defaultLocale)).has(from)) {
      return { made: false, note: `Its old address (${from}) is in use here, so no redirect was made from it` };
    }
    const { count } = await prisma.redirect.createMany({ data: [{ organizationId, from, to, status: 301 }], skipDuplicates: true });
    return { made: count === 1 };
  }
}

/**
 * Fetches one file of the source site, through the outbound guard. Only from the site's own host: the first
 * address and every redirect are checked, and at most three redirects are followed.
 */
export async function fetchSourceFile(address: string, host: string): Promise<{ body: Buffer; filename: string }> {
  let url = address;
  for (let hop = 0; hop <= 3; hop++) {
    if (!onSourceHost(url, host)) throw ApiError.badRequest(hop === 0 ? 'The file is on another host than the site, so it was not fetched' : 'The file\'s address redirects to another host, so it was not fetched');
    const last = new URL(url).pathname.split('/').pop() ?? '';
    let name = last;
    try {
      name = decodeURIComponent(last);
    } catch {
      // An escape that is not one: the name is used as it came
    }
    const filename = name.replace(/[^\w.\- ]+/g, '_').slice(-120);
    if (!filename || !filename.includes('.')) throw ApiError.badRequest('The file\'s address has no file name with an extension');
    let response;
    try {
      response = await outboundRequest(url, { method: 'GET', timeoutMs: 30_000, maxResponseBytes: maxBytesForFilename(filename), maxRedirects: 0 });
    } catch (error) {
      if (error instanceof OutboundRequestError) {
        throw ApiError.badRequest(error.code === 'TOO_LARGE' ? 'The file is larger than a file of its kind may be' : error.code === 'BLOCKED' ? 'The file\'s address is not one this server fetches from' : error.code === 'TIMEOUT' ? 'The old site did not answer in time' : 'The file could not be fetched');
      }
      throw ApiError.badRequest('The file could not be fetched');
    }
    if (response.status >= 300 && response.status < 400 && response.headers.location) {
      try {
        url = new URL(response.headers.location, url).toString();
      } catch {
        throw ApiError.badRequest('The file\'s address redirects to something that is not an address');
      }
      continue;
    }
    if (response.status !== 200) throw ApiError.badRequest(`The old site answered ${response.status} for this file`);
    return { body: response.body, filename };
  }
  throw ApiError.badRequest('The file\'s address redirects too many times');
}

export const importsService = new ImportsService();
export { KINDS as IMPORT_KINDS };
