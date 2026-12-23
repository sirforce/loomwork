/** Merge tags in emails, endings and redirect URLs (spec 053), through the engine's renderTemplate. */
import {
  endingButtonProblems,
  isEndingButtonUrl,
  renderTemplate,
  sanitizeEndingBody,
  type Ending,
  type EndingPage,
  type FormDefinition,
  type TemplateData,
} from '@loomwork-cms/forms';

const TAG = /\{([a-z_$][a-z0-9_.]*)(?::(label))?\}/gi;
/** A respondent's value in a button's label is theirs to see, but not without end. */
const BUTTON_LABEL_SHOWN = 200;
/** The most that filled-in values may add to an ending's content (the content itself is at most 10,000 characters). */
const BODY_HTML_MAX = 200_000;

/** Plain text (emails are plain text). */
export const renderText = (template: string, def: FormDefinition, data: TemplateData, singleLine = false) =>
  renderTemplate(template, def, data, { singleLine });

/** A merged value as part of a URL. A value that cannot be encoded (a lone surrogate) is left out. */
function encoded(tag: string, def: FormDefinition, data: TemplateData): string {
  try {
    return encodeURIComponent(renderTemplate(tag, def, data, { singleLine: true }));
  } catch {
    return '';
  }
}

/** A URL: every merged value is URL-encoded; the result must still be http(s). */
export function renderUrl(template: string, def: FormDefinition, data: TemplateData): string {
  const out = template.replace(TAG, (tag) => encoded(tag, def, data));
  return /^https?:\/\/[^\s]+$/i.test(out) ? out : template.replace(TAG, '');
}

export interface PublicEndingButton {
  label: string;
  url: string;
}

export interface PublicEnding {
  id: string;
  title: string | null;
  message: string | null;
  redirect_url: string | null;
  /** Spec 080: the ending's rich content with the variables filled in, holding the allowlist only. */
  body_html: string | null;
  button: PublicEndingButton | null;
}

/**
 * An ending's rich content for a site (spec 080). The stored body goes through the allowlist first, so a
 * variable can only be in text (never in a tag or an address, even in a body that was stored without the
 * check); each value is HTML-escaped where it is filled in; and the result goes through the allowlist again.
 */
export function renderEndingBody(body: string, def: FormDefinition, data: TemplateData): string {
  let size = 0;
  const filled = sanitizeEndingBody(body).replace(TAG, (tag) => {
    if (size > BODY_HTML_MAX) return '';
    const value = renderTemplate(tag, def, data, { escape: 'html' }).replace(/\r\n?|\n/g, '<br>');
    size += value.length;
    return value;
  });
  // A body that repeats a long answer many times: the site shows the plain-text message instead
  return size > BODY_HTML_MAX ? '' : sanitizeEndingBody(filled);
}

/**
 * An ending's button: the label as plain text on one line, the address with every merged value URL-encoded.
 * The address must still be an http(s) URL or a path that starts with one `/`; otherwise there is no button.
 */
export function renderEndingButton(button: Ending['button'] | undefined, def: FormDefinition, data: TemplateData): PublicEndingButton | null {
  if (button === undefined || endingButtonProblems(button).length) return null;
  const label = renderText(button.label, def, data, true).trim().slice(0, BUTTON_LABEL_SHOWN);
  // Also the characters encodeURIComponent leaves alone: a quote in an address is one careless attribute away from markup
  const url = button.url.replace(TAG, (tag) => encoded(tag, def, data).replace(/['()!*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`));
  return label && isEndingButtonUrl(url) ? { label, url } : null;
}

/** The ending as a submission is answered: with the page it goes to (spec 080, step 2; see ending-page.ts). */
export interface AnsweredEnding extends PublicEnding {
  /** Where the site takes the respondent, or null: show the ending in place. */
  page: EndingPage | null;
}

export function renderEnding(ending: Ending, def: FormDefinition, data: TemplateData, redirectOverride?: string): PublicEnding {
  const redirect = redirectOverride ?? ending.redirect_url;
  const body = typeof ending.body === 'string' && ending.body ? renderEndingBody(ending.body, def, data) : '';
  return {
    id: ending.id,
    title: ending.title ? renderText(ending.title, def, data, true) : null,
    message: ending.message ? renderText(ending.message, def, data) : null,
    redirect_url: redirect ? renderUrl(redirect, def, data) : null,
    body_html: body || null,
    button: renderEndingButton(ending.button, def, data),
  };
}
