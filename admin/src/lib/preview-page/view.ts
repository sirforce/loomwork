/**
 * What the public preview page shows of an item (spec 083, step 3): its fields as lines of text, the way the
 * History tab's View shows a version (`linesOf`). Text and structure only: no stored markup reaches the page, no
 * stored address becomes a link (where a link leads is said in words), and a picture is loaded only from this
 * installation's own media storage. What a reference points at is not named: the reader is outside the team.
 */
import { fieldLabel, linesOf, POST_FIELDS, type Line, type Schema } from '@/lib/content-history';
import type { FieldDefinition } from '@/lib/cms-api';
import type { PreviewContent } from './api';
import { mediaBases } from './paths';

export interface ShownLine {
  depth: number;
  label?: string;
  text: string;
  /** A heading inside rich text, or the heading of a row or section */
  heading?: boolean;
  /** Set only for a picture in this installation's media storage: its address, and what to call it */
  picture?: { src: string; caption: string };
}
/** A line with what is under it: a row's fields under the row */
export interface ShownNode extends ShownLine {
  children: ShownNode[];
}
export interface Section {
  field: string;
  label: string;
  lines: ShownLine[];
  /** The same lines as a tree, when the value has rows or sections; else null (paragraphs) */
  tree: ShownNode[] | null;
}

type Env = Record<string, string | undefined>;
const EMPTY = '(empty)';
export const NOT_SHOWN = '(picture, not shown in this preview)';

/**
 * The address to load a picture from, or undefined. Opening a preview must not tell a third party who opened
 * it: only a picture under this installation's own media address (`mediaBases`) is loaded. A picture anywhere
 * else, or at a relative address (which would be this Admin UI's own), is named and not loaded.
 */
export function pictureAddress(address: string | undefined, bases: string[]): string | undefined {
  if (!address || !/^https?:\/\//i.test(address)) return undefined;
  try {
    const url = new URL(address);
    if (url.username || url.password) return undefined;
    return bases.some((base) => url.href.startsWith(base)) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** The fields a post's preview carries, as the API names them */
const POST_PREVIEW_FIELDS: FieldDefinition[] = [
  ...POST_FIELDS.filter((f) => f.key !== 'seo_description'),
  { key: 'meta_description', name: 'Meta description', type: 'long_text' },
];

function shown(line: Line, bases: string[]): ShownLine {
  const base = { depth: line.depth, ...(line.label && { label: line.label }), ...((line.heading || line.row) && { heading: true }) };
  // A picture in rich text is only ever named ("Image: …"): say that it is not shown
  if (line.image) return { ...base, text: `${line.text.replace(/^Image: /, 'Picture: ')} ${NOT_SHOWN}` };
  if (line.media === undefined) return { ...base, text: line.text };
  const src = pictureAddress(line.media, bases);
  // Loaded: under it, what the picture is (its stored description, else that it is one). Not loaded: said so.
  return src ? { ...base, text: line.alt || 'Picture', picture: { src, caption: line.alt || 'Picture' } } : { ...base, text: `${line.alt ? `${line.alt} (${line.text})` : line.text} ${NOT_SHOWN}` };
}

/** Lines by how far in they are, as a tree */
export function treeOf(lines: ShownLine[]): ShownNode[] {
  const roots: ShownNode[] = [];
  const open: ShownNode[] = [];
  for (const line of lines) {
    const node: ShownNode = { ...line, children: [] };
    while (open.length > 0 && open[open.length - 1]!.depth >= line.depth) open.pop();
    (open.length ? open[open.length - 1]!.children : roots).push(node);
    open.push(node);
  }
  return roots;
}

/** Every field that holds something, in the order of the content model; and the names of those that hold nothing */
export function contentOf(content: PreviewContent, env: Env = process.env): { sections: Section[]; empty: string[] } {
  const fields = content.content_type === 'post' ? POST_PREVIEW_FIELDS : ((content.model?.fields ?? []) as FieldDefinition[]);
  const schema: Schema = { fields, components: (content.model?.components ?? {}) as Schema['components'], anonymousReferences: true };
  const bases = mediaBases(env);
  const values = content.fields ?? {};
  const known = new Set(fields.map((f) => f.key));
  const keys = [...fields.map((f) => f.key), ...Object.keys(values).filter((k) => !known.has(k))];
  const sections: Section[] = [];
  const empty: string[] = [];
  for (const key of keys) {
    // The title is the page's heading already
    if (key === 'title' && values[key] === content.title) continue;
    const lines = linesOf(values[key], fields.find((f) => f.key === key), schema);
    const label = fieldLabel(key, schema);
    if (lines.length === 0 || (lines.length === 1 && lines[0]!.text === EMPTY && !lines[0]!.label)) {
      empty.push(label);
      continue;
    }
    const all = lines.map((l) => shown(l, bases));
    sections.push({ field: key, label, lines: all, tree: all.some((l) => l.depth > 0) ? treeOf(all) : null });
  }
  return { sections, empty };
}

export const sectionsOf = (content: PreviewContent, env: Env = process.env): Section[] => contentOf(content, env).sections;
