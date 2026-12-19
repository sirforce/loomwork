/**
 * From what an export says to what will be imported (spec 074): slugs, paths, statuses. Pure functions.
 */
import type { ParsedItem } from './parse.js';

export const IMPORT_SOURCE = 'blog';

/** `blog:<host>:<id>`: how an imported item is found again by a later import of the same site */
export const importRef = (host: string, sourceId: string): string => `${IMPORT_SOURCE}:${host}:${sourceId}`.slice(0, 200);

/**
 * A name a site on the internet has: labels of letters, digits and hyphens, ending in a top-level name of
 * letters. Not an address in numbers (in any spelling), not `localhost`, not a name that only means something
 * inside a network. (The outbound guard is what stops private addresses; this keeps them from being asked for.)
 */
export function isSiteName(host: string): boolean {
  if (host.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(host)) return false;
  return !/(^|\.)(localhost|local|internal|lan|home|corp|intranet|localdomain)$/.test(host);
}

/** The host of the source site, lower case and without `www.`; null when the export names no usable site */
export function sourceHost(...candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      const name = url.hostname.toLowerCase().replace(/\.$/, '');
      if ((url.protocol === 'http:' || url.protocol === 'https:') && isSiteName(name)) return name.replace(/^www\./, '');
    } catch {
      // Not an address
    }
  }
  return null;
}

/** Whether an address is on the source site (http or https, with or without `www.`, default ports only) */
export function onSourceHost(address: string, host: string): boolean {
  try {
    const url = new URL(address);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    if (url.username || url.password) return false;
    if (url.port && url.port !== '80' && url.port !== '443') return false;
    return url.hostname.toLowerCase().replace(/^www\./, '') === host;
  } catch {
    return false;
  }
}

const FOLD: Record<string, string> = { ß: 'ss', æ: 'ae', ø: 'o', đ: 'd', ł: 'l', þ: 'th', œ: 'oe' };

/** Any text as a slug: `a-z`, `0-9`, single hyphens. Empty when nothing usable is left. */
export function toSlug(text: string, max = 100): string {
  let value = text;
  // Export slugs of non-Latin titles are percent-encoded
  if (/%[0-9a-f]{2}/i.test(value)) {
    try {
      value = decodeURIComponent(value);
    } catch {
      // Left as it is
    }
  }
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ßæøđłþœ]/g, (c) => FOLD[c] ?? c)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

/** The slug an item gets: its own, else its title's, else `<type>-<id>` */
export function itemSlug(item: Pick<ParsedItem, 'slug' | 'title' | 'source_id' | 'type'>, plainTitle: string): string {
  return toSlug(item.slug.replace(/__trashed$/, '')) || toSlug(plainTitle) || `${toSlug(item.type) || 'item'}-${toSlug(item.source_id) || '0'}`;
}

/**
 * The path part of an item's old address, when it is on the source site and is a path: `/2026/01/winter/`.
 * Null for an address that is only a query (`/?p=12`), which a redirect cannot match, and for any other site.
 */
export function oldPath(link: string, host: string): string | null {
  if (!onSourceHost(link, host)) return null;
  const url = new URL(link);
  let path: string;
  try {
    path = decodeURI(url.pathname);
  } catch {
    path = url.pathname;
  }
  path = path.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  if (path === '' || path.length > 1000 || /[\u0000-\u001f*]/.test(path)) return null;
  return path;
}

export type ImportStatusChoice = 'draft' | 'keep';

/** What an item's status becomes, and why when it is not what the source said */
export function targetStatus(item: Pick<ParsedItem, 'status' | 'has_password'>, choice: ImportStatusChoice): { status: 'draft' | 'published'; note?: string } {
  if (item.has_password) return { status: 'draft', note: 'It had a password on the old site, so it is a draft here' };
  if (choice !== 'keep') return { status: 'draft' };
  if (item.status === 'publish') return { status: 'published' };
  if (item.status === 'private') return { status: 'draft', note: 'It was private on the old site, so it is a draft here' };
  if (item.status === 'future') return { status: 'draft', note: 'It was scheduled on the old site; schedule it again here' };
  return { status: 'draft' };
}

/** Pages in an order that puts every parent before its children, each with the slugs of its ancestors. */
export function pagePaths(pages: Array<{ source_id: string; parent: string | null; slug: string }>): Map<string, string[]> {
  const byId = new Map(pages.map((p) => [p.source_id, p]));
  const out = new Map<string, string[]>();
  for (const page of pages) {
    const chain: string[] = [];
    const seen = new Set<string>();
    let at: (typeof pages)[number] | undefined = page;
    // A parent that is missing, or a loop, ends the walk: the page is then at the top
    while (at && !seen.has(at.source_id) && chain.length < 10) {
      seen.add(at.source_id);
      chain.unshift(at.slug);
      at = at.parent ? byId.get(at.parent) : undefined;
    }
    out.set(page.source_id, chain);
  }
  return out;
}

/** A name as an author's first and last name: "Ada Lovelace" → Ada / Lovelace; one word → that word / "" is not allowed, so "-" */
export function authorNames(a: { first_name: string; last_name: string; display_name: string; login: string }): { first: string; last: string } {
  const first = a.first_name.trim();
  const last = a.last_name.trim();
  if (first && last) return { first: first.slice(0, 100), last: last.slice(0, 100) };
  const words = (a.display_name.trim() || first || last || a.login).split(/\s+/).filter(Boolean);
  if (words.length >= 2) return { first: words.slice(0, -1).join(' ').slice(0, 100), last: words[words.length - 1]!.slice(0, 100) };
  return { first: (words[0] ?? 'Author').slice(0, 100), last: '' };
}

const EMAIL = /^[^\s@<>"']{1,64}@[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?\.[a-z]{2,24}$/i;
export const validEmail = (value: string): string | null => (EMAIL.test(value.trim()) && value.trim().length <= 254 ? value.trim().toLowerCase() : null);
