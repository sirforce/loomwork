/**
 * Sanitize CMS HTML for public pages. Server-side only: do not import this module from client
 * components or browser controllers (sanitize-html is not for the browser bundle).
 *
 * Allowlist: usual text formatting, headings, lists, links, images (with srcset), figure/figcaption,
 * tables, blockquote, code/pre, hr, br, span/div with class; iframes only from configured video hosts.
 */
import { sanitizeEndingBody } from '@loomwork-cms/forms';
import sanitizeHtml from 'sanitize-html';
import { safeUrl } from './urls';

const DEFAULT_IFRAME_HOSTS = ['www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com', 'player.vimeo.com'];

export interface SanitizeOptions {
  /** Hostnames allowed in iframe src (default: YouTube, youtube-nocookie, Vimeo player). */
  iframeHosts?: string[];
  /** Allow data: URLs on images (off by default). */
  allowDataImages?: boolean;
}

function allowedIframeSrc(href: string, hosts: string[]): boolean {
  try {
    const u = new URL(href);
    if (u.protocol !== 'https:') return false;
    return hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/**
 * Sanitize a CMS rich-text (or inferred HTML) string. Empty input stays empty.
 * Links with target=_blank get rel="noopener noreferrer". javascript:/data: URLs are stripped
 * (data: on images only when `allowDataImages` is set).
 */
export function sanitizeCmsHtml(dirty: string, opts: SanitizeOptions = {}): string {
  if (!dirty) return '';
  const iframeHosts = opts.iframeHosts ?? DEFAULT_IFRAME_HOSTS;
  return sanitizeHtml(dirty, {
    allowedTags: [
      ...sanitizeHtml.defaults.allowedTags,
      'img',
      'h1',
      'h2',
      'figure',
      'figcaption',
      'iframe',
      'video',
      'source',
    ],
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      a: ['href', 'name', 'target', 'rel', 'title'],
      img: ['src', 'srcset', 'sizes', 'alt', 'title', 'width', 'height', 'loading', 'decoding'],
      iframe: ['src', 'title', 'width', 'height', 'allow', 'allowfullscreen', 'frameborder', 'loading'],
      video: ['src', 'controls', 'width', 'height', 'poster'],
      source: ['src', 'type'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
      '*': ['class', 'id'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: {
      img: opts.allowDataImages ? ['http', 'https', 'data'] : ['http', 'https'],
    },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => {
        const href = safeUrl(attribs.href);
        const out: Record<string, string> = {};
        if (href) out.href = href;
        if (attribs.title) out.title = attribs.title;
        if (attribs.class) out.class = attribs.class;
        if (attribs.target === '_blank') {
          out.target = '_blank';
          out.rel = 'noopener noreferrer';
        } else if (attribs.rel) {
          out.rel = attribs.rel;
        }
        return { tagName, attribs: out };
      },
      img: (tagName, attribs) => {
        const src = attribs.src ?? '';
        const ok =
          safeUrl(src) ||
          (opts.allowDataImages && /^data:image\/(png|jpeg|gif|webp|svg\+xml);base64,/i.test(src) ? src : null);
        if (!ok) return { tagName: 'img', attribs: { alt: attribs.alt ?? '' } };
        const out: Record<string, string> = { src: ok, alt: attribs.alt ?? '' };
        for (const k of ['srcset', 'sizes', 'title', 'width', 'height', 'loading', 'decoding', 'class'] as const) {
          if (attribs[k]) out[k] = attribs[k]!;
        }
        return { tagName, attribs: out };
      },
      iframe: (tagName, attribs) => {
        const src = attribs.src ?? '';
        if (!allowedIframeSrc(src, iframeHosts)) return { tagName: 'span', attribs: {} };
        return {
          tagName,
          attribs: {
            src,
            title: attribs.title ?? '',
            width: attribs.width ?? '560',
            height: attribs.height ?? '315',
            allow: attribs.allow ?? 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture',
            allowfullscreen: 'true',
            loading: 'lazy',
            ...(attribs.class ? { class: attribs.class } : {}),
          },
        };
      },
    },
    exclusiveFilter: (frame) => {
      // No script, style, or srcdoc (srcdoc is not in allowedAttributes; drop the tag if present)
      if (frame.tag === 'script' || frame.tag === 'style') return true;
      if (frame.tag === 'iframe' && frame.attribs?.srcdoc) return true;
      return false;
    },
  });
}

/** What an ending's rich text may hold (spec 080): text formatting, links, lists, two heading levels, a quote. */
const ENDING_TAGS = ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h3', 'h4', 'blockquote'];

/**
 * Sanitize the rich text of a form ending (`body_html` in the API's answer to a submission). Narrower than
 * `sanitizeCmsHtml`: no images, iframes, embeds, tables or attributes other than a link's `href`. A link keeps its
 * `href` when it is http(s) (it then gets rel="noopener noreferrer"), mailto, tel, or a path that starts with one
 * `/`; any other address is dropped and the link's text stays. The result is then written by the allowlist the
 * API and the builder share (`sanitizeEndingBody`), so what the API answered comes out as it went in.
 */
export function sanitizeEndingHtml(dirty: string): string {
  if (!dirty) return '';
  const clean = sanitizeHtml(dirty, {
    allowedTags: ENDING_TAGS,
    allowedAttributes: { a: ['href', 'rel'] },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => {
        const href = safeUrl(attribs.href);
        const out: Record<string, string> = {};
        if (href && !href.startsWith('#')) {
          out.href = href;
          if (/^https?:/i.test(href)) out.rel = 'noopener noreferrer';
        }
        return { tagName, attribs: out };
      },
    },
  });
  return sanitizeEndingBody(clean);
}

/** Escape `<` in JSON so a `</script>` in a string cannot break out of a JSON-LD script element. */
export function safeJsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
