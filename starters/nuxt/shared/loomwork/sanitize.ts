/**
 * Sanitize CMS HTML before it is rendered. Every string that reaches `v-html` / `{@html}` (rich text, FAQ answers,
 * product descriptions, case studies, press kits) goes through `sanitizeCmsHtml` on the server; the client only
 * ever receives clean markup. Video iframes are limited to an allowlist of hosts. Pure, Node-safe (no DOM).
 *
 * Keep this module out of client bundles: call it where content is loaded (the loader and HTML builders), not in
 * Vue/Svelte components that also run in the browser.
 */
import sanitizeHtml from 'sanitize-html';
import { safeUrl } from './url';

/** Video hosts whose player iframes may appear in rich text. Override with `iframeHosts` when a site embeds others. */
export const DEFAULT_IFRAME_HOSTS = ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com', 'player.vimeo.com'] as const;

const TAGS = [
  'p', 'br', 'hr', 'div', 'span',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li',
  'a', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'small', 'mark',
  'blockquote', 'pre', 'code',
  'img', 'figure', 'figcaption', 'picture', 'source',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
  'iframe',
];

const ATTRS: Record<string, string[]> = {
  a: ['href', 'name', 'target', 'rel', 'title', 'class'],
  img: ['src', 'srcset', 'sizes', 'alt', 'title', 'width', 'height', 'loading', 'decoding', 'class'],
  source: ['src', 'srcset', 'sizes', 'type', 'media'],
  iframe: ['src', 'title', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'loading', 'referrerpolicy', 'class'],
  td: ['colspan', 'rowspan', 'scope', 'class'],
  th: ['colspan', 'rowspan', 'scope', 'class'],
  col: ['span', 'class'],
  '*': ['class', 'id'],
};

export interface SanitizeOptions {
  /** Hostnames allowed as iframe `src` (default: YouTube and Vimeo player). */
  iframeHosts?: readonly string[];
  /** When true, `data:` image URLs are kept (sample content does not need this). */
  allowDataImages?: boolean;
}

function cleanUrl(value: string, tag: string, name: string, allowDataImages: boolean): string {
  const u = safeUrl(value);
  if (!u) {
    // images may keep a data: URL when the site opts in; everything else drops the attribute
    if (allowDataImages && tag === 'img' && name === 'src' && /^data:image\/[a-z0-9.+-]+;base64,/i.test(value.trim())) return value.trim();
    return '';
  }
  return u;
}

/**
 * Allowlisted HTML for a CMS rich-text field. Scripts, styles, event handlers, `javascript:` / unsafe schemes and
 * `srcdoc` are stripped. Links that open in a new tab get `rel="noopener noreferrer"`.
 */
export function sanitizeCmsHtml(html: unknown, opts: SanitizeOptions = {}): string {
  if (typeof html !== 'string' || !html) return '';
  const iframeHosts = opts.iframeHosts ?? DEFAULT_IFRAME_HOSTS;
  const allowDataImages = !!opts.allowDataImages;
  return sanitizeHtml(html, {
    allowedTags: TAGS,
    allowedAttributes: ATTRS,
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: {
      img: allowDataImages ? ['http', 'https', 'data'] : ['http', 'https'],
      source: ['http', 'https'],
    },
    allowedSchemesAppliedToAttributes: ['href', 'src', 'cite'],
    allowProtocolRelative: false,
    allowedIframeHostnames: [...iframeHosts],
    allowIframeRelativeUrls: false,
    // class values from the editor (prose, alignment); anything goes as long as it is a class name
    allowedClasses: { '*': false },
    transformTags: {
      a: (tagName, attribs) => {
        const href = attribs.href ? cleanUrl(attribs.href, 'a', 'href', false) : '';
        const out: Record<string, string> = { ...attribs };
        if (href) out.href = href;
        else delete out.href;
        if (out.target === '_blank') {
          const rel = new Set((out.rel ?? '').split(/\s+/).filter(Boolean));
          rel.add('noopener');
          rel.add('noreferrer');
          out.rel = [...rel].join(' ');
        }
        delete out.srcdoc;
        return { tagName, attribs: out };
      },
      img: (tagName, attribs) => {
        const out: Record<string, string> = { ...attribs };
        if (out.src) {
          const src = cleanUrl(out.src, 'img', 'src', allowDataImages);
          if (src) out.src = src;
          else delete out.src;
        }
        delete out.srcdoc;
        return { tagName, attribs: out };
      },
      iframe: (tagName, attribs) => {
        const out: Record<string, string> = { ...attribs };
        delete out.srcdoc;
        if (out.src) {
          const src = cleanUrl(out.src, 'iframe', 'src', false);
          if (src) out.src = src;
          else delete out.src;
        }
        return { tagName, attribs: out };
      },
    },
    exclusiveFilter: (frame) => frame.tag === 'iframe' && !frame.attribs?.src,
  });
}

/** JSON for a `<script type="application/ld+json">` block: `<` is escaped so the content cannot close the tag. */
export const safeJsonLd = (data: unknown): string => JSON.stringify(data).replace(/</g, '\\u003c');
