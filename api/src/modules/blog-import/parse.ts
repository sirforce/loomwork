/**
 * Reads a blog export file (spec 074): the RSS 2.0 export with the export namespaces that the most widely used
 * blogging platform writes. Streaming: the file is never held whole, and one item at a time is handed on.
 *
 * What this parser will not do, by construction:
 * - No DTD. A document type declaration ends the read: there are no entity declarations, so no entity
 *   expansion ("billion laughs") and no external entities. Only the five predefined entities and numeric
 *   character references are understood; any other entity reference is an error.
 * - No reading of anything outside the stream: no includes, no URLs.
 * - No unbounded text: every field has a size limit, and so have the element depth and the count of items.
 *
 * The namespace URIs below are the format's own and cannot be avoided.
 */
import { SaxesParser } from 'saxes';
import { BlogExportError } from './errors.js';
import { StructureGuard } from './guard.js';

const EXPORT_NS = /^http:\/\/wordpress\.org\/export\/\d+\.\d+\/$/;
const EXCERPT_NS = /^http:\/\/wordpress\.org\/export\/\d+\.\d+\/excerpt\/$/;
const CONTENT_NS = 'http://purl.org/rss/1.0/modules/content/';
const DC_NS = 'http://purl.org/dc/elements/1.1/';

export interface ParseLimits {
  /** Bytes of the whole file */
  maxBytes: number;
  /** Characters of an item's content */
  maxContent: number;
  /** Characters of any other text (titles, slugs, addresses) */
  maxText: number;
  /** Items, authors and terms together */
  maxEntries: number;
  maxDepth: number;
  /** Categories and tags on one item, and meta entries read from one item */
  maxPerItem: number;
  /** Characters of one tag, attributes included */
  maxTag: number;
}

export const DEFAULT_LIMITS: ParseLimits = {
  maxBytes: 100 * 1024 * 1024,
  maxContent: 2 * 1024 * 1024,
  maxText: 2000,
  maxEntries: 200_000,
  maxDepth: 24,
  maxPerItem: 200,
  maxTag: 8192,
};

export interface ParsedSite {
  title: string;
  /** The site's address, as the export gives it */
  link: string;
  base_url: string;
}
export interface ParsedAuthor {
  login: string;
  email: string;
  display_name: string;
  first_name: string;
  last_name: string;
}
export interface ParsedTerm {
  kind: 'category' | 'tag';
  slug: string;
  name: string;
}
export interface ParsedItem {
  /** The source's own id for the item: what a second import matches on */
  source_id: string;
  /** post, page, attachment, or whatever else the source calls it */
  type: string;
  title: string;
  /** Its old address */
  link: string;
  slug: string;
  /** publish, draft, pending, private, future, trash, inherit, … */
  status: string;
  /** UTC, ISO 8601, or null when the source has none that can be read */
  date: string | null;
  /** The author's login */
  creator: string;
  content: string;
  excerpt: string;
  parent: string | null;
  has_password: boolean;
  categories: Array<{ slug: string; name: string }>;
  tags: Array<{ slug: string; name: string }>;
  /** The source id of the attachment that is its featured image */
  thumbnail_id: string | null;
  /** Attachments: where the file is */
  attachment_url: string | null;
  /** Attachments: the image's alternative text */
  alt: string | null;
  comments: number;
  /** A field was cut at its size limit */
  oversized: string[];
}

export interface ParseHandlers {
  site?: (site: ParsedSite) => void | Promise<void>;
  author?: (author: ParsedAuthor) => void | Promise<void>;
  term?: (term: ParsedTerm) => void | Promise<void>;
  item?: (item: ParsedItem) => void | Promise<void>;
}

export interface ParseSummary {
  site: ParsedSite;
  bytes: number;
  authors: number;
  terms: number;
  items: number;
}

export { BlogExportError, type ParseErrorCode } from './errors.js';

type Entry = { kind: 'author'; value: ParsedAuthor } | { kind: 'term'; value: ParsedTerm } | { kind: 'item'; value: ParsedItem };

const emptyItem = (): ParsedItem => ({
  source_id: '', type: '', title: '', link: '', slug: '', status: '', date: null, creator: '', content: '', excerpt: '', parent: null,
  has_password: false, categories: [], tags: [], thumbnail_id: null, attachment_url: null, alt: null, comments: 0, oversized: [],
});

/** "2026-03-01 14:05:00" (UTC, as the export writes it) → ISO 8601; null for the zero date and anything unreadable */
export function exportDate(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m || m[1] === '0000') return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])));
  if (Number.isNaN(date.getTime()) || date.getUTCFullYear() < 1990 || date.getUTCFullYear() > 2100) return null;
  // The parts must be a real date (no 31st of February rolled over)
  return date.getUTCMonth() === Number(m[2]) - 1 && date.getUTCDate() === Number(m[3]) ? date.toISOString() : null;
}

/**
 * Parse an export from a stream of bytes. Handlers may be async: the stream is not read further until they
 * are done (so a slow database holds the read back, and memory stays flat).
 */
export async function parseBlogExport(source: AsyncIterable<Uint8Array | string>, handlers: ParseHandlers = {}, over: Partial<ParseLimits> = {}): Promise<ParseSummary> {
  const limits = { ...DEFAULT_LIMITS, ...over };
  const parser = new SaxesParser({ xmlns: true, position: true });
  // Every piece passes the guard first: what breaks a limit never reaches the parser (see guard.ts)
  const guard = new StructureGuard({ maxTag: limits.maxTag, maxAside: 64 * 1024, maxRun: Math.max(limits.maxContent * 4, 1024 * 1024), maxDepth: limits.maxDepth });
  const site: ParsedSite = { title: '', link: '', base_url: '' };
  const summary: ParseSummary = { site, bytes: 0, authors: 0, terms: 0, items: 0 };

  /** `ns:local` names from the root down; unknown namespaces as `?:local` */
  const path: string[] = [];
  let failure: BlogExportError | null = null;
  let sawRss = false;
  let sawExportNs = false;
  let siteSent = false;
  const pending: Entry[] = [];

  let text = '';
  let textLimit = 0;
  let textCut = false;
  let capture = false;

  let author: ParsedAuthor | null = null;
  let term: (ParsedTerm & { taxonomy: string }) | null = null;
  let item: ParsedItem | null = null;
  let itemTerm: { domain: string; nicename: string } | null = null;
  let meta: { key: string; value: string } | null = null;
  let metaCount = 0;
  let dateGmt = '';
  let dateLocal = '';

  const fail = (error: BlogExportError) => {
    failure ??= error;
  };
  // (Read through a function: the handlers above set it, which the compiler cannot follow at the places below)
  const failed = (): BlogExportError | null => failure;
  const prefix = (uri: string): string => (uri === '' ? '' : EXPORT_NS.test(uri) ? 'wp' : EXCERPT_NS.test(uri) ? 'excerpt' : uri === CONTENT_NS ? 'content' : uri === DC_NS ? 'dc' : '?');
  const begin = (limit: number) => {
    text = '';
    textLimit = limit;
    textCut = false;
    capture = true;
  };
  const take = (): string => {
    capture = false;
    const out = text;
    text = '';
    return out;
  };
  const count = () => {
    if (summary.authors + summary.terms + summary.items >= limits.maxEntries) fail(new BlogExportError('TOO_MANY', `This file has more than ${limits.maxEntries.toLocaleString('en-US')} entries, which is more than one import takes. Split the export (by date or by author) and import the parts.`));
  };

  parser.on('error', (error) => {
    const message = error.message.replace(/^\d+:\d+: ?/, '');
    // An entity that is not one of the five XML knows means a DTD was expected to define it: never honoured
    fail(new BlogExportError('NOT_XML', `This file is not well-formed XML (line ${parser.line}): ${message.slice(0, 200)}`, parser.line));
  });
  parser.on('doctype', () => {
    fail(new BlogExportError('DOCTYPE', 'This file has a document type declaration (<!DOCTYPE …>). An export file has none, and one is never read: it is how a file asks a parser to expand or fetch things.'));
  });
  parser.on('xmldecl', (decl) => {
    if (decl.encoding && !/^utf-?8$/i.test(decl.encoding)) fail(new BlogExportError('ENCODING', `This file says it is encoded as ${decl.encoding.slice(0, 30)}. Only UTF-8 exports can be read.`));
  });

  parser.on('opentag', (tag) => {
    if (failure) return;
    const name = `${prefix(tag.uri)}${tag.uri === '' ? '' : ':'}${tag.local}`;
    path.push(name);
    if (path.length > limits.maxDepth) return fail(new BlogExportError('TOO_DEEP', 'This file is nested more deeply than an export file is.'));
    if (path.length === 1) {
      if (name !== 'rss') return fail(new BlogExportError('NOT_AN_EXPORT', 'This is not a blog export file: an export starts with an <rss> element.'));
      sawRss = true;
      return;
    }
    if (name.startsWith('wp:')) sawExportNs = true;
    const where = path.join('/');

    if (where === 'rss/channel/wp:author') {
      author = { login: '', email: '', display_name: '', first_name: '', last_name: '' };
    } else if (where === 'rss/channel/wp:category') {
      term = { kind: 'category', slug: '', name: '', taxonomy: 'category' };
    } else if (where === 'rss/channel/wp:tag') {
      term = { kind: 'tag', slug: '', name: '', taxonomy: 'post_tag' };
    } else if (where === 'rss/channel/wp:term') {
      term = { kind: 'category', slug: '', name: '', taxonomy: '' };
    } else if (where === 'rss/channel/item') {
      item = emptyItem();
      metaCount = 0;
      dateGmt = '';
      dateLocal = '';
    } else if (where === 'rss/channel/item/category' && item) {
      const attr = (local: string) => Object.values(tag.attributes).find((a) => a.local === local && a.uri === '')?.value ?? '';
      itemTerm = { domain: attr('domain').slice(0, 100), nicename: attr('nicename').slice(0, limits.maxText) };
      begin(limits.maxText);
    } else if (where === 'rss/channel/item/wp:postmeta' && item) {
      meta = metaCount++ < limits.maxPerItem ? { key: '', value: '' } : null;
    } else if (where === 'rss/channel/item/wp:comment' && item) {
      item.comments++;
    } else if (path.length === 3 && path[1] === 'channel') {
      // title, link, wp:base_site_url, wp:base_blog_url
      begin(limits.maxText);
    } else if (path.length === 4 && (author || term || item)) {
      begin(item && name === 'content:encoded' ? limits.maxContent : item && name === 'excerpt:encoded' ? Math.min(limits.maxContent, 20_000) : limits.maxText);
    } else if (path.length === 5 && meta && path[3] === 'wp:postmeta') {
      begin(limits.maxText);
    }
  });

  const onText = (chunk: string) => {
    if (failure || !capture) return;
    const room = textLimit - text.length;
    if (chunk.length > room) {
      text += chunk.slice(0, Math.max(room, 0));
      textCut = true;
    } else text += chunk;
  };
  parser.on('text', onText);
  parser.on('cdata', onText);

  parser.on('closetag', () => {
    if (failure) return;
    const where = path.join('/');
    const name = path[path.length - 1]!;
    const cut = textCut;
    const value = capture ? take() : '';
    path.pop();

    if (path.length === 2 && path[1] === 'channel' && !where.startsWith('rss/channel/item') && !author && !term) {
      if (name === 'title') site.title = value.trim();
      else if (name === 'link') site.link = value.trim();
      else if (name === 'wp:base_site_url' && !site.base_url) site.base_url = value.trim();
      else if (name === 'wp:base_blog_url') site.base_url = value.trim();
      return;
    }

    if (author) {
      if (where === 'rss/channel/wp:author') {
        if (author.login) {
          count();
          summary.authors++;
          pending.push({ kind: 'author', value: author });
        }
        author = null;
      } else if (path.length === 3) {
        const v = value.trim();
        if (name === 'wp:author_login') author.login = v;
        else if (name === 'wp:author_email') author.email = v;
        else if (name === 'wp:author_display_name') author.display_name = v;
        else if (name === 'wp:author_first_name') author.first_name = v;
        else if (name === 'wp:author_last_name') author.last_name = v;
      }
      return;
    }

    if (term) {
      if (path.length === 2) {
        const kind = term.taxonomy === 'category' ? 'category' : term.taxonomy === 'post_tag' ? 'tag' : null;
        // Other taxonomies (menus, formats) are not content
        if (kind && term.slug) {
          count();
          summary.terms++;
          pending.push({ kind: 'term', value: { kind, slug: term.slug, name: term.name || term.slug } });
        }
        term = null;
      } else if (path.length === 3) {
        const v = value.trim();
        if (name === 'wp:category_nicename' || name === 'wp:tag_slug' || name === 'wp:term_slug') term.slug = v;
        else if (name === 'wp:cat_name' || name === 'wp:tag_name' || name === 'wp:term_name') term.name = v;
        else if (name === 'wp:term_taxonomy') term.taxonomy = v;
      }
      return;
    }

    if (!item) return;
    if (where === 'rss/channel/item') {
      item.date = exportDate(dateGmt) ?? exportDate(dateLocal);
      count();
      summary.items++;
      pending.push({ kind: 'item', value: item });
      item = null;
      return;
    }
    if (where === 'rss/channel/item/category') {
      const termOf = itemTerm;
      itemTerm = null;
      if (!termOf?.nicename) return;
      const list = termOf.domain === 'category' ? item.categories : termOf.domain === 'post_tag' ? item.tags : null;
      if (list && list.length < limits.maxPerItem && !list.some((t) => t.slug === termOf.nicename)) list.push({ slug: termOf.nicename, name: value.trim() || termOf.nicename });
      return;
    }
    if (meta) {
      if (where === 'rss/channel/item/wp:postmeta') {
        if (meta.key === '_thumbnail_id' && /^\d{1,20}$/.test(meta.value.trim())) item.thumbnail_id = meta.value.trim();
        else if (meta.key === '_wp_attachment_image_alt') item.alt = meta.value.trim().slice(0, 500);
        meta = null;
      } else if (name === 'wp:meta_key') meta.key = value.trim();
      else if (name === 'wp:meta_value') meta.value = value;
      return;
    }
    if (path.length !== 3) return;
    if (cut) item.oversized.push(name);
    const v = value.trim();
    switch (name) {
      case 'title': item.title = v; break;
      case 'link': item.link = v; break;
      case 'dc:creator': item.creator = v; break;
      case 'content:encoded': item.content = value; break;
      case 'excerpt:encoded': item.excerpt = value; break;
      case 'wp:post_id': item.source_id = v; break;
      case 'wp:post_name': item.slug = v; break;
      case 'wp:status': item.status = v; break;
      case 'wp:post_type': item.type = v; break;
      case 'wp:post_parent': item.parent = v && v !== '0' ? v : null; break;
      case 'wp:post_password': item.has_password = v !== ''; break;
      case 'wp:post_date_gmt': dateGmt = v; break;
      case 'wp:post_date': dateLocal = v; break;
      case 'wp:attachment_url': item.attachment_url = v; break;
      default: break;
    }
  });

  const drain = async () => {
    // The site's own lines come before its authors and items: it is known by the time the first entry is
    if (!siteSent && pending.length > 0) {
      siteSent = true;
      await handlers.site?.(site);
    }
    while (pending.length) {
      const entry = pending.shift()!;
      if (entry.kind === 'author') await handlers.author?.(entry.value);
      else if (entry.kind === 'term') await handlers.term?.(entry.value);
      else await handlers.item?.(entry.value);
    }
  };

  const decoder = new TextDecoder('utf-8');
  for await (const chunk of source) {
    const piece = typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    summary.bytes += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.byteLength;
    if (summary.bytes > limits.maxBytes) throw new BlogExportError('TOO_LARGE', `This file is larger than ${Math.round(limits.maxBytes / (1024 * 1024))} MB. Split the export (by date or by author) and import the parts.`);
    guard.check(piece);
    parser.write(piece);
    const stopped = failed();
    if (stopped) throw stopped;
    await drain();
  }
  const rest = decoder.decode();
  guard.check(rest);
  parser.write(rest);
  // Nothing that looks like an element at all: say what is wrong with the file, not with its syntax
  if (!failure && path.length === 0 && !sawRss && summary.bytes === 0) throw new BlogExportError('NOT_AN_EXPORT', 'This file is empty.');
  if (!failure) parser.close();
  const ended = failed();
  if (ended) throw ended;
  if (!sawRss) throw new BlogExportError('NOT_AN_EXPORT', 'This file is empty, or is not XML.');
  if (!sawExportNs) throw new BlogExportError('NOT_AN_EXPORT', 'This is an RSS file, but not a blog export: it has none of the export\'s own elements (authors, post ids, statuses). Use the "export" tool of the blog, not its feed.');
  if (!siteSent) await handlers.site?.(site);
  await drain();
  return summary;
}
