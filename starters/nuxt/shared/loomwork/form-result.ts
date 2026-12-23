/**
 * An ending on a page of the site (spec 080, step 2). When the API's answer to a submission names a page
 * (`ending.page`), the form keeps the rendered ending (its title, rich text and button: no answer) in the browser's
 * `sessionStorage` and goes to that page, where `form-result-dom.ts` shows it once, at the top of the content, and
 * removes it from storage as it reads it. The server never renders a result, so pages stay cacheable; a reload,
 * another tab or a shared link shows the page without it. Nothing of the form is put in a URL.
 *
 * This module is the small part every page loads: the path check, what is stored, and `mountFormResult`, which
 * fetches the reader only when an entry is waiting. Framework-neutral, no dependencies.
 */

/** The one `sessionStorage` key a site uses. */
export const RESULT_KEY = 'lw-form-result';
/** How long a stored result may wait for its page (milliseconds). */
export const RESULT_MAX_AGE = 10 * 60 * 1000;
/** Longer entries are neither written nor read. */
export const RESULT_MAX_LENGTH = 200_000;
const PATH_MAX = 2000;

/** The page an ending is shown on, as the API answers it. */
export interface EndingPage {
  /** A path on this site that starts with one `/` (with the locale prefix where the site uses one). */
  path: string;
  /** The page's title; may be empty. */
  title: string;
}

/** What is kept for the page: the rendered ending and nothing of the respondent's answers. */
export interface StoredResult {
  v: 1;
  /** The page it is for. */
  path: string;
  /** When it was stored (`Date.now()`). */
  at: number;
  title: string;
  /** Plain text, kept only when the ending has no rich text. */
  message?: string;
  body_html: string | null;
  button: { label: string; url: string } | null;
}

/**
 * May a site go to this path after a submit? It starts with one `/` (not `//` or `/\`, which browsers read as
 * another host), holds no control character or whitespace, and is at most 2,000 characters.
 * The same rule as `isEndingPagePath` of `@loomwork-cms/forms` (a test holds the two together). It is written out
 * here because every page loads this module: importing the form engine for one check would put it on every page.
 */
export function isEndingPagePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || path.length > PATH_MAX) return false;
  if (path.charCodeAt(0) !== 47 || path.charCodeAt(1) === 47 || path.charCodeAt(1) === 92) return false;
  // eslint-disable-next-line no-control-regex
  return !/[\s\u0000-\u0020\u007f-\u009f]/.test(path);
}

/** `ending.page` when it can be followed, else null (an older API has none; a bad path is never followed). */
export function endingPage(raw: unknown): EndingPage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { path, title } = raw as { path?: unknown; title?: unknown };
  if (!isEndingPagePath(path)) return null;
  return { path, title: typeof title === 'string' ? title.trim().slice(0, 200) : '' };
}

/** A path for comparing: without query and fragment, and without a trailing slash (`/` stays). The locale prefix is kept. */
export function normalizePath(path: string): string {
  const bare = path.split(/[?#]/)[0]!.replace(/\/+$/, '');
  return bare || '/';
}

/** The browser's session storage, or null where there is none or it may not be touched (some private modes). */
export function sessionStore(): Storage | null {
  try {
    return (globalThis as { sessionStorage?: Storage }).sessionStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Keep an ending for its page. False when it could not be kept (no storage, storage that throws, a path that may
 * not be followed, an entry that is too long): the caller then shows the ending in place.
 */
export function storeResult(
  ending: { title: string; message?: string; body_html: string | null; button: { label: string; url: string } | null },
  page: EndingPage,
  storage: Pick<Storage, 'setItem'> | null = sessionStore(),
  now: number = Date.now()
): boolean {
  if (!storage || !isEndingPagePath(page.path)) return false;
  const entry: StoredResult = {
    v: 1,
    path: normalizePath(page.path),
    at: now,
    title: ending.title,
    ...(!ending.body_html && ending.message && { message: ending.message }),
    body_html: ending.body_html || null,
    button: ending.button ? { label: ending.button.label, url: ending.button.url } : null,
  };
  try {
    const text = JSON.stringify(entry);
    if (text.length > RESULT_MAX_LENGTH) return false;
    storage.setItem(RESULT_KEY, text);
    return true;
  } catch {
    return false;
  }
}

/** Is an entry waiting? (Cheap: the reader is only fetched when this says yes.) */
export function hasStoredResult(storage: Pick<Storage, 'getItem'> | null = sessionStore()): boolean {
  try {
    return !!storage && storage.getItem(RESULT_KEY) !== null;
  } catch {
    return false;
  }
}

/**
 * Take a shown result off the page. Call after every client-side navigation: where a framework keeps the same
 * `<main>` element from one page to the next (SvelteKit does), the panel would otherwise stay on the next page.
 * Nothing to do with storage: the entry left it when the panel was shown.
 */
export function clearFormResult(doc: Pick<Document, 'querySelectorAll'> | undefined = (globalThis as { document?: Document }).document): void {
  doc?.querySelectorAll('[data-lw-result]').forEach((panel) => panel.remove());
}

/**
 * Call once on every page, after the page is in the DOM (and hydrated, in a framework): when a result is waiting,
 * loads the reader and lets it show the result or throw it away. A page without one loads nothing more.
 */
export function mountFormResult(load: () => Promise<{ showFormResult: () => unknown }> = () => import('./form-result-dom')): void {
  if (!hasStoredResult()) return;
  void load()
    .then((m) => m.showFormResult())
    .catch(() => {});
}
