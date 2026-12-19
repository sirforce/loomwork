/**
 * Text from a blog export, made safe and usable (spec 074). Everything in an export is someone else's document:
 * HTML goes through an allow-list, and titles and names are text.
 */
import sanitizeHtml from 'sanitize-html';

const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'small', 'sub', 'sup', 'abbr', 'cite', 'q', 'kbd', 'span', 'div',
  'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
];

/**
 * HTML through an allow-list. Scripts, styles, forms, iframes, objects and embeds go with what is inside them;
 * event attributes, `style`, `class` and `id` are dropped; links and images keep only http, https (and mailto,
 * tel for links). Comments (the export's block markers among them) are removed.
 */
export function sanitizeImportedHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      a: ['href', 'title'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan', 'scope'],
      ol: ['start'],
      abbr: ['title'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'iframe', 'object', 'embed', 'form', 'svg', 'math', 'template', 'select', 'button', 'head', 'title'],
    // An empty link or image left by a removed address is noise
    // (…and a paragraph that held only something that was removed)
    exclusiveFilter: (frame) => ((frame.tag === 'a' || frame.tag === 'p') && !frame.text.trim() && !frame.mediaChildren?.length) || (frame.tag === 'img' && !frame.attribs.src),
  }).trim();
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#039': "'", hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };

/** A title or a name: no markup, entities read once, one line. `<b>Fish &amp; chips</b>` → `Fish & chips` */
export function plainText(value: string, max = 255): string {
  const stripped = sanitizeHtml(value, { allowedTags: [], allowedAttributes: {}, nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'iframe', 'object', 'embed', 'svg', 'math'] });
  const decoded = stripped.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+|#039);/gi, (whole, name: string) => {
    const key = name.toLowerCase();
    if (key in NAMED) return NAMED[key]!;
    if (key.startsWith('#')) {
      const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
      // Not a control character, not out of range
      return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
    }
    return whole;
  });
  return decoded.replace(/[\t\n\r]+/g, ' ').replace(/[\u0000-\u001f\u007f\ufffd]+/g, '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

const HAS_BLOCKS = /<(p|div|h[1-6]|ul|ol|li|dl|blockquote|pre|table|figure|hr)\b|<!--\s*wp:/i;
const WHOLE_CAPTION = /^\[caption\b[^\]]{0,500}\][^]*\[\/caption\]$/i;

/**
 * Classic posts are stored without paragraph tags: a blank line is a paragraph, a line break is a line break.
 * Text that has any block markup of its own (paragraphs, lists, code blocks, the export's block markers) is
 * left exactly as it is: guessing at paragraphs inside a list or a code sample breaks it. A part that is one
 * captioned image is not wrapped.
 */
export function withParagraphs(html: string): string {
  if (HAS_BLOCKS.test(html) || !/\S/.test(html)) return html;
  return html
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => (part.length < 20_000 && WHOLE_CAPTION.test(part) ? part : `<p>${part.replace(/\n/g, '<br>')}</p>`))
    .join('\n');
}

export interface ShortcodeReport {
  /** Name → how many, for every shortcode left in the text */
  left: Record<string, number>;
  captions: number;
}

// A word in brackets is a shortcode when it has attributes, a closing tag, or is one everyone knows
const KNOWN = new Set(['gallery', 'embed', 'audio', 'video', 'playlist', 'caption', 'contact-form', 'contact-form-7', 'toc', 'youtube', 'vimeo']);
const SHORTCODE = /\[(\/?)([a-z][a-z0-9_-]{1,40})((?:\s+[^\]\n]{0,500})?)\]/gi;
const MAX_CAPTION = 20_000;
const MAX_CAPTIONS = 2000;

/** The first `<img …>` of a text, found without a pattern that can be made slow */
function firstImage(text: string): { tag: string; start: number; end: number } | null {
  const lower = text.toLowerCase();
  for (let at = lower.indexOf('<img'); at !== -1; at = lower.indexOf('<img', at + 4)) {
    const after = lower[at + 4];
    if (after !== undefined && !/[\s/>]/.test(after)) continue;
    const end = text.indexOf('>', at);
    if (end === -1) return null;
    return { tag: text.slice(at, end + 1), start: at, end: end + 1 };
  }
  return null;
}

/**
 * `[caption]<img> words[/caption]` becomes a figure; the other shortcodes are counted and left as text.
 * Found by walking the text once (a pattern over "anything up to the closing tag" takes minutes on text made
 * to make it so).
 */
export function shortcodes(html: string): { html: string; report: ShortcodeReport } {
  const report: ShortcodeReport = { left: {}, captions: 0 };
  const lower = html.toLowerCase();
  let out = '';
  let from = 0;
  // Where the next closing tag is. It only ever moves forward, so the text is searched for it once in all.
  let closeAt = -2;
  for (let at = lower.indexOf('[caption', from); at !== -1 && report.captions < MAX_CAPTIONS; at = lower.indexOf('[caption', from)) {
    const next = lower[at + 8];
    const openEnd = next === ']' || next === ' ' || next === '\t' || next === '\n' ? html.indexOf(']', at) : -1;
    if (openEnd !== -1 && closeAt !== -1 && closeAt < openEnd) closeAt = lower.indexOf('[/caption]', openEnd);
    // No closing tag anywhere ahead: nothing more here can be a caption
    if (closeAt === -1) break;
    const close = openEnd === -1 || openEnd - at > 600 ? -1 : closeAt;
    // Not a caption, never closed, or too long to be one: left as it is, and looked past
    if (close === -1 || close - openEnd > MAX_CAPTION) {
      out += html.slice(from, at + 8);
      from = at + 8;
      continue;
    }
    const inner = html.slice(openEnd + 1, close);
    const image = firstImage(inner);
    out += html.slice(from, at);
    if (image) {
      report.captions++;
      // The words are what is left once the image (and a link that was only around it) is taken out
      const words = `${inner.slice(0, image.start)}${inner.slice(image.end)}`.replace(/<a\b[^>]{0,2000}>\s*<\/a>/i, '').trim();
      out += `<figure>${image.tag}${words ? `<figcaption>${words}</figcaption>` : ''}</figure>`;
    } else out += inner;
    from = close + 10;
  }
  out += html.slice(from);

  const closing = new Set<string>();
  for (const m of out.matchAll(SHORTCODE)) if (m[1] === '/') closing.add(m[2]!.toLowerCase());
  for (const m of out.matchAll(SHORTCODE)) {
    const name = m[2]!.toLowerCase();
    if (m[1] === '/') continue;
    if (KNOWN.has(name) || closing.has(name) || /=/.test(m[3] ?? '')) report.left[name] = (report.left[name] ?? 0) + 1;
  }
  return { html: out, report };
}

/** How many embeds the sanitizer will take out: iframes, objects, embeds, scripts */
export function countEmbeds(html: string): number {
  return (html.match(/<(iframe|object|embed|script)\b/gi) ?? []).length;
}

/** How an address of the source site is looked up: host without `www.`, path as written; no scheme, query or size suffix */
export function mediaKey(address: string): string | null {
  const m = /^(?:https?:)?\/\/([^/?#\s"'<>]+)(\/[^?#\s"'<>]*)/i.exec(address);
  if (!m) return null;
  const host = m[1]!.toLowerCase().replace(/^www\./, '');
  const path = m[2]!.replace(/(?:-\d{1,5}x\d{1,5}|-scaled|-rotated)(\.[A-Za-z0-9]{2,5})$/, '$1');
  return `${host}${path}`;
}

/** A new address as it may stand in an attribute: nothing that could end one */
const attributeSafe = (url: string) => url.replace(/"/g, '%22').replace(/'/g, '%27').replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\s/g, '%20');

/**
 * Replaces the addresses of imported files in a text with their new ones. A sized variant of an image
 * (`photo-300x200.jpg`, `photo-scaled.jpg`) is the same file here, as is the address with or without `www.`,
 * http or https. The text is walked once, whatever the number of files: every address on the source host is
 * looked up (`moved` is keyed by `mediaKey`).
 */
export function rewriteMediaUrls(html: string, moved: ReadonlyMap<string, string>, host: string): { html: string; replaced: number } {
  if (moved.size === 0 || !host) return { html, replaced: 0 };
  let replaced = 0;
  const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?:https?:)?//(?:www\\.)?${escaped}/[^\\s"'<>)\\\\]{1,2000}`, 'gi');
  const out = html.replace(pattern, (address: string) => {
    const key = mediaKey(address);
    const to = key ? moved.get(key) : undefined;
    if (!to) return address;
    replaced++;
    return attributeSafe(to);
  });
  return { html: out, replaced };
}

/** The full treatment of an item's content: captions, paragraphs, the allow-list. */
export function importedHtml(raw: string): { html: string; shortcodes: ShortcodeReport; embeds: number } {
  const embeds = countEmbeds(raw);
  // Paragraphs first, on the text as it was written (a caption that becomes a figure would look like a block)
  const coded = shortcodes(withParagraphs(raw));
  return { html: sanitizeImportedHtml(coded.html), shortcodes: coded.report, embeds };
}
