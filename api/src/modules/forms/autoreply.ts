/**
 * Autoreply merge: never put free-text visitor values in the subject; strip URLs and cap length in the body (M1).
 * Admin-only fields are already excluded from `{all_fields}` by @loomwork-cms/forms.
 */
import { renderTemplate, type FormDefinition, type TemplateData } from '@loomwork-cms/forms';

const URL_RE = /\bhttps?:\/\/[^\s<>\]]+/gi;
const WWW_RE = /\bwww\.[^\s<>\]]+/gi;
const MERGE_MAX = 80;

/** Safe subject: only `{form_name}` and fixed text; visitor field merges become empty. */
export function renderAutoreplySubject(template: string, def: FormDefinition, data: TemplateData): string {
  const safe = template.replace(/\{([a-z_$][a-z0-9_.]*)(?::(label))?\}/gi, (_match, key: string) => {
    if (key === 'form_name') return renderTemplate('{form_name}', def, data, { singleLine: true });
    return '';
  });
  return safe.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 250) || 'Thank you';
}

function scrub(value: string): string {
  return value
    .replace(URL_RE, '[link removed]')
    .replace(WWW_RE, '[link removed]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, MERGE_MAX);
}

/** Body merge: scrub and cap every substituted value; strip URLs from the final text too. */
export function renderAutoreplyBody(template: string, def: FormDefinition, data: TemplateData): string {
  const scrubbedAnswers: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data.answers)) {
    if (typeof v === 'string') scrubbedAnswers[k] = scrub(v);
    else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const parts = Object.fromEntries(
        Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, typeof pv === 'string' ? scrub(pv) : pv])
      );
      scrubbedAnswers[k] = parts;
    } else scrubbedAnswers[k] = v;
  }
  const scrubbedHidden = Object.fromEntries(
    Object.entries(data.hidden ?? {}).map(([k, v]) => [k, scrub(String(v))])
  );
  const rendered = renderTemplate(template, def, { ...data, answers: scrubbedAnswers, hidden: scrubbedHidden });
  return rendered.replace(URL_RE, '[link removed]').replace(WWW_RE, '[link removed]');
}
