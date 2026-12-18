/**
 * Text that changed between two builds of the same sample package (pages, posts, collection items, authors), as
 * `{ from, to }` replacements for import mode update_media: alt text and captions that described a replaced photo.
 *
 * Items are matched by their natural keys (page and post slugs, collection key and ref, author slug), versions by
 * locale and draft flag, and fields by position. A short string that changed becomes one whole-string replacement;
 * in long text (post bodies, multi-line fields) the change is narrowed to the attribute value, element text or line
 * it sits in. Replacements shorter than MIN_FROM characters are dropped: too likely to match something else.
 */
export const MIN_FROM = 8;

export interface TextChange {
  from: string;
  to: string;
}

type Version = { locale?: string; is_draft?: boolean } & Record<string, unknown>;
type Item = { versions?: Version[] } & Record<string, unknown>;
interface Pkg {
  pages?: Item[];
  posts?: Item[];
  collection_items?: Item[];
  authors?: Array<Record<string, unknown>>;
}

const BOUNDARY = new Set(['"', '\n', '>', '<']);

/** The smallest replacement that turns `a` into `b` and is safe to apply as a substring. */
export function narrow(a: string, b: string): TextChange | null {
  if (a === b) return null;
  const short = !a.includes('\n') && !b.includes('\n') && a.length <= 300 && !/[<>"]/.test(a + b);
  if (short) return a.length >= MIN_FROM ? { from: a, to: b } : null;

  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  let start = p;
  while (start > 0 && !BOUNDARY.has(a[start - 1]!)) start--;
  let end = s; // characters kept at the end, shared by both
  while (end > 0 && !BOUNDARY.has(a[a.length - end]!)) end--;
  const pick = (st: number, en: number) => ({ from: a.slice(st, a.length - en), to: b.slice(st, b.length - en) });
  let change = pick(start, end);
  if (change.from.trim().length < MIN_FROM) {
    // Widen to the whole line
    while (start > 0 && a[start - 1] !== '\n') start--;
    while (end > 0 && a[a.length - end] !== '\n') end--;
    change = pick(start, end);
  }
  return change.from.trim().length >= MIN_FROM ? change : null;
}

/** Changes between two strings; text with the same number of lines is compared line by line, so two edits far
 * apart (two images in one post) become two replacements instead of one long one. */
export function changes(a: string, b: string): TextChange[] {
  if (a === b) return [];
  const al = a.split('\n');
  const bl = b.split('\n');
  if (al.length > 1 && al.length === bl.length) {
    return al.flatMap((line, i) => changes(line, bl[i]!));
  }
  const c = narrow(a, b);
  return c ? [c] : [];
}

function walk(a: unknown, b: unknown, out: TextChange[]) {
  if (typeof a === 'string' && typeof b === 'string') {
    out.push(...changes(a, b));
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) walk(a[i], b[i], out);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const k of Object.keys(a as object)) if (k in (b as object)) walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], out);
  }
}

function byKey<T>(list: T[] | undefined, key: (x: T) => string): Map<string, T> {
  return new Map((list ?? []).map((x) => [key(x), x]));
}

const versionKey = (v: Version) => `${v.locale ?? ''}:${v.is_draft ? 'draft' : 'published'}`;

export function textChanges(previous: unknown, next: unknown): TextChange[] {
  const a = (previous ?? {}) as Pkg;
  const b = (next ?? {}) as Pkg;
  const out: TextChange[] = [];
  const items: Array<[Item[] | undefined, Item[] | undefined, (x: Item) => string]> = [
    [a.pages, b.pages, (x) => String(x.slug)],
    [a.posts, b.posts, (x) => String(x.slug)],
    [a.collection_items, b.collection_items, (x) => `${String(x.collection)}:${String(x.ref)}`],
  ];
  for (const [oldList, newList, key] of items) {
    const newer = byKey(newList, key);
    for (const o of oldList ?? []) {
      const n = newer.get(key(o));
      if (!n) continue;
      const nv = byKey(n.versions, versionKey);
      for (const v of o.versions ?? []) {
        const w = nv.get(versionKey(v));
        if (w) walk(v, w, out);
      }
    }
  }
  const authors = byKey(b.authors, (x) => String(x.slug));
  for (const o of a.authors ?? []) {
    const n = authors.get(String(o.slug));
    if (n) walk(o, n, out);
  }
  // One replacement per `from`; a text that changed in two different ways is left alone
  const seen = new Map<string, TextChange | null>();
  for (const c of out) {
    const prev = seen.get(c.from);
    if (prev === undefined) seen.set(c.from, c);
    else if (prev && prev.to !== c.to) seen.set(c.from, null);
  }
  return [...seen.values()].filter((c): c is TextChange => c !== null).sort((x, y) => x.from.localeCompare(y.from));
}
