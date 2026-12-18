/**
 * Post HTML as it goes into a feed. A feed reader that honours `type="html"` renders what it is given, so the
 * feed carries the same kind of allowlisted HTML the sites render: text formatting, headings, lists, links,
 * images, tables, quotes and code. No scripts, styles, event handlers, frames, forms or `javascript:` URLs.
 */
import sanitizeHtml from 'sanitize-html';

export function sanitizeFeedHtml(html: string): string {
  if (!html) return '';
  return sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'h1', 'h2', 'figure', 'figcaption'],
    allowedAttributes: {
      a: ['href', 'title'],
      img: ['src', 'srcset', 'sizes', 'alt', 'title', 'width', 'height'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https'] },
    allowProtocolRelative: false,
    // Dropped with their contents, not just unwrapped
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript', 'iframe', 'object', 'embed'],
  });
}
