/**
 * The rich content of an ending (spec 080): one allowlist, shared by the API (when a form is saved and when an
 * ending is answered), the builder and sites.
 *
 * `endingBodyProblems` says what a form's owner must fix; `sanitizeEndingBody` returns markup that holds the
 * allowlist and nothing else. Both read the markup with one small parser: a single pass, no DOM, no regular
 * expression over the whole text. The sanitizer never copies a tag from its input: it writes the allowed tags
 * itself and escapes everything else, so however a browser would have read the input, the output is plain.
 */

import { PAGE_PATH } from './content.js';

/** The tags an ending's content may hold. Only `a` takes an attribute, `href`. */
export const ENDING_BODY_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h3', 'h4', 'blockquote'] as const;
export const ENDING_BODY_MAX = 10000;
export const ENDING_BUTTON_LABEL_MAX = 60;
export const ENDING_BUTTON_URL_MAX = 2000;

export interface EndingButton {
  /** 1 to 60 characters of plain text; merge variables allowed. */
  label: string;
  /** An http(s) URL or a path that starts with one `/`; merge variables are URL-encoded when filled in. */
  url: string;
}

/** The page an ending sends the respondent to, as the API answers it (spec 080, step 2). */
export interface EndingPage {
  /** The page's address on the site: a path that starts with one `/`. */
  path: string;
  /** The page's title, for a link to it ("Continue to …"). Empty when it may not be told. */
  title: string;
}

const ALLOWED = new Set<string>(ENDING_BODY_TAGS);
/** Tags whose content is not text for a reader: dropped with what they hold. */
const DROPPED_WITH_CONTENT = new Set(['script', 'style']);
const MAX_PROBLEMS = 20;
const NAME_SHOWN = 30;
const NAMED: Record<string, string> = { amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'", sol: '/', excl: '!', quest: '?' };
const HREF_NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const ESCAPED: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** A page type or a slug: letters and digits, joined by `-` or `_` */
const NAME_PART = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i;
const NAME_PART_MAX = 255;
const MERGE_TAG = /\{([a-z_$][a-z0-9_.]*)(?::(label))?\}/gi;

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isDigit = (c: number) => c >= 48 && c <= 57;
const isHex = (c: number) => isDigit(c) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
/** A character that has no place in text: a control character other than tab, line feed and carriage return. */
const isControl = (c: number) => (c < 32 && c !== 9 && c !== 10 && c !== 13) || (c >= 127 && c <= 159);
const validCodePoint = (cp: number) => cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) && !isControl(cp);
const shown = (name: string) => (name.length > NAME_SHOWN ? `${name.slice(0, NAME_SHOWN)}…` : name);
const escapeAttribute = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPED[c]!);

interface Entity {
  end: number;
  /** A numeric reference: the code point it names (capped above the last valid one). */
  codePoint?: number;
  /** A named reference, without `&` and `;`. */
  name?: string;
}

/** The character reference that starts at `i` (where `&` is), or null. A numeric one may lack its `;`, as browsers allow. */
function readEntity(s: string, i: number): Entity | null {
  let j = i + 1;
  if (s.charCodeAt(j) === 35) {
    j++;
    const hex = s.charCodeAt(j) === 120 || s.charCodeAt(j) === 88;
    if (hex) j++;
    const start = j;
    let cp = 0;
    for (; j < s.length; j++) {
      const c = s.charCodeAt(j);
      if (!(hex ? isHex(c) : isDigit(c))) break;
      if (cp <= 0x10ffff) cp = cp * (hex ? 16 : 10) + (isDigit(c) ? c - 48 : (c | 32) - 87);
    }
    if (j === start) return null;
    if (s.charCodeAt(j) === 59) j++;
    return { end: j, codePoint: cp };
  }
  const start = j;
  while (j < s.length && j - start < 32 && (isLetter(s.charCodeAt(j)) || (j > start && isDigit(s.charCodeAt(j))))) j++;
  if (j === start || s.charCodeAt(j) !== 59) return null;
  return { end: j + 1, name: s.slice(start, j) };
}

/** An attribute's value as a browser reads it, or null when it holds a reference this module does not decode. */
function decodeHref(raw: string): string | null {
  if (raw.indexOf('&') < 0) return raw;
  let out = '';
  for (let i = 0; i < raw.length; ) {
    if (raw.charCodeAt(i) !== 38) {
      out += raw[i++];
      continue;
    }
    const entity = readEntity(raw, i);
    if (!entity) {
      out += '&';
      i++;
      continue;
    }
    if (entity.codePoint !== undefined) {
      if (!validCodePoint(entity.codePoint)) return null;
      out += String.fromCodePoint(entity.codePoint);
    } else {
      const c = HREF_NAMED[entity.name!];
      if (c === undefined) return null;
      out += c;
    }
    i = entity.end;
  }
  return out;
}

/**
 * Whether a link in an ending may go to this address (already decoded): `http(s)://…`, `mailto:…`, `tel:…` or a
 * path that starts with one `/`. No whitespace, control character or backslash anywhere, so nothing a browser
 * would strip or rewrite can turn it into another kind of address.
 */
export function isEndingHref(href: string): boolean {
  if (typeof href !== 'string' || href.length === 0 || href.length > ENDING_BUTTON_URL_MAX) return false;
  if (/[\s\u0000-\u0020\u007f-\u009f\\]/.test(href)) return false;
  if (href.charCodeAt(0) === 47) return href.charCodeAt(1) !== 47;
  return /^https?:\/\/[^/?#]/i.test(href) || /^mailto:./i.test(href) || /^tel:\+?[0-9][0-9().-]*(?:;[a-z0-9=-]+)*$/i.test(href);
}

/** Whether an ending's button may go to this address: an `http(s)` URL or a path that starts with one `/`. */
export function isEndingButtonUrl(url: string): boolean {
  return isEndingHref(url) && !/^(?:mailto|tel):/i.test(url);
}

function parse(html: string): { problems: string[]; out: string } {
  const problems = new Set<string>();
  const problem = (p: string) => {
    if (problems.size < MAX_PROBLEMS) problems.add(p);
  };
  const n = html.length;
  let out = '';
  /** Open allowed tags. `written` is false for a link that was dropped (its closing tag is dropped with it). */
  const stack: Array<{ name: string; written: boolean }> = [];
  const open = new Map<string, number>();
  /** Tags closed early by a closing tag out of order: their own closing tags, later, close nothing. */
  const closedEarly = new Map<string, number>();
  const push = (name: string, written: boolean) => {
    stack.push({ name, written });
    open.set(name, (open.get(name) ?? 0) + 1);
  };
  const pop = () => {
    const top = stack.pop()!;
    open.set(top.name, open.get(top.name)! - 1);
    if (top.written) out += `</${top.name}>`;
    return top;
  };
  /** The text just before this point ended with an escaped "<". */
  let afterEscapedLt = false;
  let finished = true;
  let i = 0;

  const text = (decoded: string | undefined) => {
    if (afterEscapedLt && decoded !== undefined && decoded.length === 1) {
      const c = decoded.charCodeAt(0);
      if (isLetter(c) || c === 47 || c === 33 || c === 63) problem('text that would become a tag when decoded is not allowed (an escaped "<" before a tag name)');
    }
    afterEscapedLt = decoded === '<';
  };

  while (i < n) {
    const c = html.charCodeAt(i);

    if (c === 38) {
      const entity = readEntity(html, i);
      if (!entity) {
        out += '&amp;';
        afterEscapedLt = false;
        i++;
        continue;
      }
      if (entity.codePoint !== undefined) {
        if (validCodePoint(entity.codePoint)) {
          const ch = String.fromCodePoint(entity.codePoint);
          text(ch);
          const raw = html.slice(i, entity.end);
          out += ESCAPED[ch] ?? (raw.endsWith(';') ? raw : `${raw};`);
        }
      } else {
        text(NAMED[entity.name!] ?? '');
        out += html.slice(i, entity.end);
      }
      i = entity.end;
      continue;
    }

    if (c !== 60) {
      if (c === 62) out += '&gt;';
      else if (!isControl(c)) out += html[i];
      if (afterEscapedLt) text(html[i]);
      i++;
      continue;
    }

    // "<"
    afterEscapedLt = false;
    const next = html.charCodeAt(i + 1);
    if (next === 33 || next === 63) {
      let close = '>';
      let from = i + 2;
      if (next === 63) problem('processing instructions are not allowed');
      else if (html.startsWith('<!--', i)) {
        problem('comments are not allowed');
        close = '-->';
      } else if (html.startsWith('<![CDATA[', i)) {
        problem('CDATA sections are not allowed');
        close = ']]>';
        from = i + 9;
      } else problem('declarations are not allowed');
      const end = html.indexOf(close, from);
      i = end < 0 ? n : end + close.length;
      continue;
    }

    const closing = next === 47;
    const nameStart = i + (closing ? 2 : 1);
    if (!isLetter(html.charCodeAt(nameStart))) {
      problem('a "<" that is not part of a tag must be written &lt;');
      out += '&lt;';
      i++;
      continue;
    }
    let j = nameStart;
    while (j < n) {
      const d = html.charCodeAt(j);
      if (isSpace(d) || d === 47 || d === 62) break;
      j++;
    }
    const written = html.slice(nameStart, j);
    const name = /^[a-z0-9]+$/i.test(written) ? written.toLowerCase() : written;
    const allowed = ALLOWED.has(name);

    if (closing) {
      const end = html.indexOf('>', j);
      if (end < 0) {
        problem('a tag is not finished: its ">" is missing');
        finished = false;
        break;
      }
      i = end + 1;
      if (!allowed) {
        problem(`<${shown(name)}> is not allowed`);
        continue;
      }
      if (!open.get(name)) {
        const early = closedEarly.get(name) ?? 0;
        if (early > 0) closedEarly.set(name, early - 1);
        else problem(`</${name}> has no opening tag`);
        continue;
      }
      if (stack[stack.length - 1]!.name !== name) problem(`</${name}> closes <${stack[stack.length - 1]!.name}>: tags must be closed in the order they were opened`);
      while (stack.length) {
        const top = pop();
        if (top.name === name) break;
        closedEarly.set(top.name, (closedEarly.get(top.name) ?? 0) + 1);
      }
      continue;
    }

    // An opening tag: its attributes, up to ">"
    let href: string | null | undefined;
    let selfClosing = false;
    let ended = false;
    while (j < n) {
      const d = html.charCodeAt(j);
      if (isSpace(d)) {
        j++;
        continue;
      }
      if (d === 62) {
        j++;
        ended = true;
        break;
      }
      if (d === 47) {
        j++;
        selfClosing = html.charCodeAt(j) === 62;
        continue;
      }
      const attrStart = j;
      j++;
      while (j < n) {
        const e = html.charCodeAt(j);
        if (isSpace(e) || e === 47 || e === 62 || e === 61) break;
        j++;
      }
      const attr = html.slice(attrStart, j).toLowerCase();
      while (j < n && isSpace(html.charCodeAt(j))) j++;
      let value: string | null = null;
      if (html.charCodeAt(j) === 61) {
        j++;
        while (j < n && isSpace(html.charCodeAt(j))) j++;
        const q = html.charCodeAt(j);
        if (q === 34 || q === 39) {
          const end = html.indexOf(html[j]!, j + 1);
          if (end < 0) {
            j = n;
            break;
          }
          value = html.slice(j + 1, end);
          j = end + 1;
        } else {
          const valueStart = j;
          while (j < n && !isSpace(html.charCodeAt(j)) && html.charCodeAt(j) !== 62) j++;
          value = html.slice(valueStart, j);
        }
      }
      if (!allowed) continue;
      if (name === 'a' && attr === 'href') {
        if (href !== undefined) problem('a link has more than one href');
        else href = value === null ? '' : decodeHref(value);
      } else problem(`attribute "${shown(attr)}" on <${name}> is not allowed`);
    }
    if (!ended) {
      problem('a tag is not finished: its ">" is missing');
      finished = false;
      break;
    }
    i = j;

    if (!allowed) {
      problem(`<${shown(name)}> is not allowed`);
      if (DROPPED_WITH_CONTENT.has(name) && !selfClosing) i = afterClosingTag(html, name, i);
      continue;
    }
    if (name === 'br') {
      out += '<br>';
      continue;
    }
    if (selfClosing) problem(`<${name}> cannot be closed with "/>"`);
    if (name !== 'a') {
      out += `<${name}>`;
      push(name, true);
      continue;
    }
    if (open.get('a')) {
      problem('a link cannot be inside another link');
      push('a', false);
    } else if (href === undefined) {
      out += '<a>';
      push('a', true);
    } else if (href !== null && /[{}]/.test(href)) {
      problem("a link's address cannot hold a variable");
      push('a', false);
    } else if (href === null || !isEndingHref(href)) {
      problem('a link must go to an http(s), mailto or tel address, or to a path that starts with one /');
      push('a', false);
    } else {
      out += `<a href="${escapeAttribute(href)}"${/^https?:/i.test(href) ? ' rel="noopener noreferrer"' : ''}>`;
      push('a', true);
    }
  }

  while (stack.length) {
    const top = pop();
    if (finished) problem(`<${top.name}> is not closed`);
  }
  return { problems: [...problems], out };
}

/** Where the text continues after `</name …>`, looked for from `from` without regard to case; the end when there is none. */
function afterClosingTag(html: string, name: string, from: number): number {
  const n = html.length;
  for (let i = html.indexOf('</', from); i >= 0; i = html.indexOf('</', i + 2)) {
    if (html.slice(i + 2, i + 2 + name.length).toLowerCase() !== name) continue;
    const after = html.charCodeAt(i + 2 + name.length);
    if (!(isSpace(after) || after === 47 || after === 62)) continue;
    const end = html.indexOf('>', i);
    return end < 0 ? n : end + 1;
  }
  return n;
}

/**
 * What stops this content from being saved as an ending's `body`, as readable messages that name the tag or
 * the attribute (never a value). Empty when it is fine. At most twenty, each once.
 */
export function endingBodyProblems(html: string): string[] {
  if (typeof html !== 'string') return ['content must be text'];
  if (html.length > ENDING_BODY_MAX) return ['content must be at most 10,000 characters'];
  return parse(html).problems;
}

/**
 * The content with everything outside the allowlist removed: other tags (a script or a style with what it
 * holds, any other tag without its text), attributes, addresses a link may not have (the link goes, its text
 * stays), comments. Open tags are closed, loose `<`, `>` and `&` are escaped, and a link that leaves the site
 * gets `rel="noopener noreferrer"`. Applying it twice changes nothing more.
 */
export function sanitizeEndingBody(html: string): string {
  return typeof html === 'string' ? parse(html).out : '';
}

/** The part of an http(s) URL that says where it goes: user, host and port, up to the first `/`, `?` or `#`. '' for a path. */
function authorityOf(url: string): string {
  const scheme = /^https?:\/\//i.exec(url);
  if (!scheme) return '';
  const rest = url.slice(scheme[0].length);
  const end = rest.search(/[/?#]/);
  return end < 0 ? rest : rest.slice(0, end);
}

/** What stops this value from being saved as an ending's `button`. Empty when it is fine. */
export function endingButtonProblems(button: unknown): string[] {
  if (!button || typeof button !== 'object' || Array.isArray(button)) return ['button must have a label and a url'];
  const { label, url, ...rest } = button as Record<string, unknown>;
  const problems: string[] = [];
  if (typeof label !== 'string' || !label.trim() || label.length > ENDING_BUTTON_LABEL_MAX) problems.push(`button label must be 1 to ${ENDING_BUTTON_LABEL_MAX} characters`);
  else if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(label)) problems.push('button label must be one line of plain text');
  if (typeof url === 'string' && url.length > ENDING_BUTTON_URL_MAX) problems.push('button url must be at most 2,000 characters');
  // Whoever fills in a variable must not choose where the button goes: only what is asked for there
  else if (typeof url === 'string' && /[{}]/.test(authorityOf(url))) problems.push('button url can only have a variable in its path or query, not in its scheme or host');
  // With every variable empty, and with every variable filled: the address must be good both ways
  else if (typeof url !== 'string' || !isEndingButtonUrl(url.replace(MERGE_TAG, '')) || !isEndingButtonUrl(url.replace(MERGE_TAG, 'x'))) {
    problems.push('button url must be an http(s) URL or a path that starts with one /');
  }
  for (const key of Object.keys(rest)) problems.push(`button has an unknown property "${shown(key)}"`);
  return problems;
}

/**
 * An ending's `page`: the reference a reference field in content writes, `/v2/pages/<page type>/<slug>/` (`*` for a
 * single page), with nothing else in it: no host, no query, no `..`, no variable. Null when it is anything else.
 */
export function parseEndingPage(page: unknown): { page_type: string; slug: string } | null {
  if (typeof page !== 'string' || page.length > 2 * NAME_PART_MAX + 12) return null;
  const match = PAGE_PATH.exec(page);
  if (!match) return null;
  const [, type, slug] = match as unknown as [string, string, string];
  if (type.length > NAME_PART_MAX || slug.length > NAME_PART_MAX) return null;
  if ((type !== '*' && !NAME_PART.test(type)) || !NAME_PART.test(slug)) return null;
  return { page_type: type, slug };
}

/** What stops this value from being saved as an ending's `page`. Empty when it is fine. */
export function endingPageProblems(page: unknown): string[] {
  return parseEndingPage(page) ? [] : ['page must be a reference to a page, /v2/pages/<page type>/<slug>/'];
}

/**
 * Whether a site may go to this path after a submission (`ending.page.path`): it starts with one `/` (not `//`
 * or `/\`), holds no whitespace or control character, and is at most 2,000 characters. Otherwise the ending is
 * shown in place.
 */
export function isEndingPagePath(path: string): boolean {
  if (typeof path !== 'string' || path.length === 0 || path.length > ENDING_BUTTON_URL_MAX) return false;
  if (path.charCodeAt(0) !== 47 || path.charCodeAt(1) === 47 || path.charCodeAt(1) === 92) return false;
  return !/[\s\u0000-\u0020\u007f-\u009f]/.test(path);
}
