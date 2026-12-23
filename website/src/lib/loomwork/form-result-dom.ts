/**
 * Shows an ending on the page it was sent to (spec 080, step 2; see form-result.ts). Loaded only when an entry is
 * waiting in `sessionStorage`. The entry is removed from storage before anything else, then checked as if a
 * stranger wrote it (any script on the origin can write to storage): its path must be this page's, its time at most
 * ten minutes ago, its rich text goes through `sanitizeEndingBody` (the allowlist the API uses) right where it is
 * put on the page, and its button is checked as in an ending shown in place. Anything else is dropped unshown.
 */
import { sanitizeEndingBody } from '@loomwork-cms/forms';
import { endingButton, isOutbound, type EndingButton } from './forms';
import { isEndingPagePath, normalizePath, RESULT_KEY, RESULT_MAX_AGE, RESULT_MAX_LENGTH, sessionStore } from './form-result';

/** A result that may be shown: `body_html` is sanitized. */
export interface FormResult {
  title: string;
  /** Plain text, shown when there is no rich text. */
  message: string;
  body_html: string;
  button: EndingButton | null;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => ESC[c]!);

/**
 * The result waiting for this page, or null. Whatever is stored is removed first, so it is shown at most once and
 * an entry for another page, an old one or a broken one does not linger.
 */
export function takeResult(pathname: string, storage: Pick<Storage, 'getItem' | 'removeItem'> | null = sessionStore(), now: number = Date.now()): FormResult | null {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(RESULT_KEY) ?? null;
    if (raw !== null) storage!.removeItem(RESULT_KEY);
  } catch {
    return null;
  }
  if (typeof raw !== 'string' || raw.length > RESULT_MAX_LENGTH) return null;
  let entry: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    entry = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (entry.v !== 1 || !isEndingPagePath(entry.path) || normalizePath(entry.path) !== normalizePath(pathname)) return null;
  if (typeof entry.at !== 'number' || !Number.isFinite(entry.at) || entry.at > now || now - entry.at > RESULT_MAX_AGE) return null;
  if (typeof entry.title !== 'string') return null;
  const title = entry.title.trim().slice(0, 500);
  const body = typeof entry.body_html === 'string' ? sanitizeEndingBody(entry.body_html).trim() : '';
  const message = !body && typeof entry.message === 'string' ? entry.message.trim().slice(0, 5000) : '';
  const button = endingButton(entry.button);
  if (!title && !body && !message && !button) return null;
  return { title: title || 'Thank you', message, body_html: body, button };
}

/**
 * The result panel: a status region that takes focus, with the title as an `h2` (the body's own headings are `h3`
 * and `h4`), the rich text or else the plain message, the button, and Dismiss. Everything but `body_html`
 * (sanitized by `takeResult`) is escaped here.
 */
export function resultPanelHtml(r: FormResult): string {
  const button = endingButton(r.button);
  return [
    '<section class="lw-result" data-lw-result role="status" tabindex="-1" aria-labelledby="lw-result-title">',
    `<h2 class="lw-result__title" id="lw-result-title">${esc(r.title)}</h2>`,
    r.body_html ? `<div class="lw-result__body" data-lw-ending-body>${r.body_html}</div>` : r.message ? `<p class="lw-result__message">${esc(r.message)}</p>` : '',
    '<p class="lw-result__actions">',
    button ? `<a class="button button--primary" data-lw-ending-button href="${esc(button.url)}"${isOutbound(button.url) ? ' rel="noopener noreferrer"' : ''}>${esc(button.label)}</a>` : '',
    '<button type="button" class="lw-result__dismiss" data-lw-result-dismiss>Dismiss</button>',
    '</p>',
    '</section>',
  ].join('');
}

/** The parts of a document `showFormResult` uses (so tests can pass a small stand-in). */
export interface ResultDocument {
  location: { pathname: string };
  querySelector(selector: string): Element | null;
  body: Element | null;
}

/**
 * Take the waiting result and, when it is for this page, put it first in the page's main content and focus it.
 * Dismiss removes it and gives focus back to the main content. Returns whether a result was shown.
 */
export function showFormResult(doc: ResultDocument = document, storage: Pick<Storage, 'getItem' | 'removeItem'> | null = sessionStore(), now: number = Date.now()): boolean {
  const result = takeResult(doc.location.pathname, storage, now);
  if (!result) return false;
  const main = doc.querySelector('main') ?? doc.body;
  if (!main) return false;
  main.querySelector('[data-lw-result]')?.remove();
  main.insertAdjacentHTML('afterbegin', resultPanelHtml(result));
  const panel = main.querySelector<HTMLElement>('[data-lw-result]');
  if (!panel) return false;
  panel.querySelector('[data-lw-result-dismiss]')?.addEventListener('click', () => {
    panel.remove();
    // focus goes back to the content, not to nowhere; a <main> that cannot take focus yet is made focusable
    const content = main as Partial<HTMLElement>;
    if (!content.hasAttribute?.('tabindex')) content.setAttribute?.('tabindex', '-1');
    content.focus?.();
  });
  panel.focus();
  return true;
}
