'use client';

/**
 * An ending as a site shows it (spec 080): the title, then the rich content when there is one (otherwise the
 * plain-text message), then the button. Used by the live preview, with the answers typed there, and by the
 * ending editor, with sample values.
 *
 * The content is filled in as the API fills it (values HTML-escaped, the allowlist of `@loomwork-cms/forms`
 * applied before and after). It is then put on the page as React elements built from an inert document, tag by
 * tag from the same allowlist: never as markup, so this screen has its own second check, as every site has.
 */
import { createElement, useMemo, type MouseEvent, type ReactNode } from 'react';
import {
  ENDING_BODY_TAGS,
  endingButtonProblems,
  isEndingButtonUrl,
  isEndingHref,
  parseEndingPage,
  renderTemplate,
  sanitizeEndingBody,
  type Answers,
  type Ending,
  type FormDefinition,
  type TemplateData,
} from '@loomwork-cms/forms';
import { cn } from '@/lib/utils';

const TAG = /\{([a-z_$][a-z0-9_.]*)(?::(label))?\}/gi;
const ALLOWED = new Set<string>(ENDING_BODY_TAGS);

/** The content with its variables filled in, as the API answers it in `body_html`. */
export function endingBodyHtml(body: string, def: FormDefinition, data: TemplateData): string {
  const filled = sanitizeEndingBody(body).replace(TAG, (tag) => renderTemplate(tag, def, data, { escape: 'html' }).replace(/\r\n?|\n/g, '<br>'));
  return sanitizeEndingBody(filled);
}

/** The button with its variables filled in, as the API answers it; null when it is not usable. */
export function endingButton(button: Ending['button'] | undefined, def: FormDefinition, data: TemplateData): { label: string; url: string } | null {
  if (button === undefined || endingButtonProblems(button).length) return null;
  const label = renderTemplate(button.label, def, data, { singleLine: true }).trim();
  const url = button.url.replace(TAG, (tag) => {
    try {
      return encodeURIComponent(renderTemplate(tag, def, data, { singleLine: true })).replace(/['()!*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    } catch {
      return '';
    }
  });
  return label && isEndingButtonUrl(url) ? { label, url } : null;
}

/** An answer for every question, to show an ending before anyone has answered. */
export function sampleAnswers(def: FormDefinition): Answers {
  const out: Answers = {};
  for (const f of def.fields) {
    const first = f.options?.[0]?.value;
    switch (f.type) {
      case 'statement':
      case 'heading':
      case 'section':
      case 'hidden':
      case 'file':
      case 'calculation':
        break;
      case 'email':
        out[f.key] = 'ada@example.com';
        break;
      case 'phone':
        out[f.key] = '+1 555 0100';
        break;
      case 'url':
        out[f.key] = 'https://example.com';
        break;
      case 'number':
        out[f.key] = 3;
        break;
      case 'rating':
      case 'scale':
        out[f.key] = 4;
        break;
      case 'nps':
        out[f.key] = 9;
        break;
      case 'date':
        out[f.key] = '2026-01-15';
        break;
      case 'time':
        out[f.key] = '10:30';
        break;
      case 'yes_no':
      case 'consent':
        out[f.key] = true;
        break;
      case 'single_choice':
      case 'dropdown':
        if (first !== undefined) out[f.key] = first;
        break;
      case 'multi_choice':
        if (first !== undefined) out[f.key] = [first];
        break;
      case 'name':
        out[f.key] = { first: 'Ada', last: 'Lovelace' };
        break;
      case 'address':
        out[f.key] = { line1: '12 Harbor Street', city: 'Portland', postal_code: '97201' };
        break;
      case 'long_text':
        out[f.key] = 'A few words about what I need.';
        break;
      default:
        out[f.key] = /name/i.test(`${f.key} ${f.label ?? ''}`) ? 'Ada Lovelace' : `Sample ${(f.label ?? f.key).toLowerCase()}`;
    }
  }
  return out;
}

/** React elements for markup that already went through `sanitizeEndingBody`: allowed tags only, `href` checked again. */
function toElements(html: string): ReactNode[] {
  if (typeof DOMParser === 'undefined' || !html) return [];
  // An inert document: nothing in it runs or loads
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  let key = 0;
  const walk = (node: Node): ReactNode => {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1) return null;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    const children = [...el.childNodes].map(walk);
    if (!ALLOWED.has(tag)) return tag === 'script' || tag === 'style' ? null : createElement('span', { key: key++ }, ...children);
    if (tag === 'br') return createElement('br', { key: key++ });
    if (tag !== 'a') return createElement(tag, { key: key++ }, ...children);
    const href = el.getAttribute('href');
    if (href === null || !isEndingHref(href)) return createElement('span', { key: key++ }, ...children);
    return createElement('a', { key: key++, href, ...(/^https?:/i.test(href) && { rel: 'noopener noreferrer' }) }, ...children);
  };
  return [...doc.body.childNodes].map(walk);
}

const CONTENT_CLASS =
  'space-y-2 text-left text-sm [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:font-semibold [&_li]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5';

interface Props {
  ending: Ending;
  definition: FormDefinition;
  data: TemplateData;
  className?: string;
  /** Links are shown, not followed (the builder is not the site). Default true. */
  inert?: boolean;
  /** Say under the ending which page it is shown on, when it goes to one. Default true. */
  landing?: boolean;
}

export function EndingView({ ending, definition: def, data, className, inert = true, landing = true }: Props) {
  const page = landing && !ending.redirect_url ? parseEndingPage(ending.page) : null;
  const html = useMemo(() => (typeof ending.body === 'string' && ending.body ? endingBodyHtml(ending.body, def, data) : ''), [ending.body, def, data]);
  const content = useMemo(() => toElements(html), [html]);
  const button = endingButton(ending.button, def, data);
  const stay = inert ? (e: MouseEvent) => { if ((e.target as Element).closest('a')) e.preventDefault(); } : undefined;

  if (ending.redirect_url) {
    return (
      <div className={cn('py-4 text-center text-sm text-muted-foreground', className)}>
        <p>The respondent is sent to</p>
        <p className="mt-1 break-all font-mono text-xs text-foreground">{ending.redirect_url}</p>
        <p className="mt-1 text-xs">The title, the content and the button are not shown.</p>
      </div>
    );
  }
  return (
    // The click handler only stops links from leaving the builder
    <div className={cn('text-center', className)} onClick={stay}>
      <h2 className="font-display text-2xl font-semibold">{renderTemplate(ending.title ?? 'Thank you', def, data, { singleLine: true })}</h2>
      {html ? (
        <div className={cn('mt-3', CONTENT_CLASS)} data-ending-content>
          {content}
        </div>
      ) : ending.message ? (
        <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{renderTemplate(ending.message, def, data)}</p>
      ) : null}
      {button && (
        <a href={button.url} {...(/^https?:/i.test(button.url) && { rel: 'noopener noreferrer' })} className="mt-5 inline-flex h-11 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          {button.label}
        </a>
      )}
      {page && (
        <p className="mt-5 text-xs text-muted-foreground">
          Shown at the top of the page <span className="font-mono text-foreground">{`${page.page_type === '*' ? 'single page' : page.page_type} / ${page.slug}`}</span>, once.
        </p>
      )}
    </div>
  );
}
