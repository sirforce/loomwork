/**
 * The markup of a CMS form: every step and field as accessible, native controls. Framework-neutral (a string),
 * so both starters render the same form; `form-dom.ts` then drives it in the browser (steps, logic, validation,
 * submit). Every value from the definition is escaped.
 */
import { ADDRESS_PARTS, sanitizeEndingBody, type Field, type FormDefinition } from '@loomwork-cms/forms';
import { endingPage } from './form-result';
import { endingButton, FILE_BLOCKED, FILE_DEMO_BLOCKED, FILE_DEMO_NOTE, FILE_NOTE, fileLabel, hasControl, initialState, isFormUpload, isOutbound, layoutSteps, progress, type FormFilesMode, type FormState, type SiteForm } from './forms';
import { defaultReturnPath, FILES_FIELD, nativeStateValue, RETURN_FIELD, STATE_FIELD, type FormFlash } from './form-native';

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);

const NAME_LABELS: Record<string, string> = { prefix: 'Title', first: 'First name', middle: 'Middle name', last: 'Last name', suffix: 'Suffix' };
const NAME_AUTOCOMPLETE: Record<string, string> = { prefix: 'honorific-prefix', first: 'given-name', middle: 'additional-name', last: 'family-name', suffix: 'honorific-suffix' };
const ADDRESS_LABELS: Record<string, string> = { line1: 'Address', line2: 'Address line 2', city: 'City', region: 'State, province or region', postal_code: 'Postal code', country: 'Country' };
const ADDRESS_AUTOCOMPLETE: Record<string, string> = { line1: 'address-line1', line2: 'address-line2', city: 'address-level2', region: 'address-level1', postal_code: 'postal-code', country: 'country-name' };

const INPUT: Record<string, { type: string; inputmode?: string; autocomplete?: string }> = {
  short_text: { type: 'text' },
  email: { type: 'email', autocomplete: 'email' },
  phone: { type: 'tel', autocomplete: 'tel' },
  url: { type: 'url', autocomplete: 'url' },
  number: { type: 'text', inputmode: 'decimal' },
  date: { type: 'date' },
  time: { type: 'time' },
};

export interface FormHtmlOptions {
  /** Prefix for element ids, unique per page. */
  idPrefix?: string;
  submitLabel?: string;
  /** The text shown where a file upload would go on a site that takes no files. A required file field says more. */
  fileNote?: string;
  /** What a file field does (default: the form's `files`, else `off`): upload it, demonstrate a picker, or a note. */
  files?: FormFilesMode;
  /** Where the form posts without JavaScript (default `/api/forms/<key>`). */
  action?: string;
  /** The page that shows the result of a submit without JavaScript (default `/forms/<key>`). */
  returnTo?: string;
  /** The result of a submit without JavaScript: values, errors and the step to show, or the ending. */
  flash?: FormFlash | null;
}

const attr = (name: string, v: unknown) => (v === undefined || v === null || v === false || v === '' ? '' : v === true ? ` ${name}` : ` ${name}="${esc(v)}"`);

function described(id: string, f: Field) {
  return [f.help ? `${id}-help` : '', `${id}-error`].filter(Boolean).join(' ');
}

function helpAndError(id: string, f: Field, error?: string) {
  return `${f.help ? `<p class="lw-help" id="${id}-help">${esc(f.help)}</p>` : ''}<p class="lw-error" id="${id}-error"${error ? `>${esc(error)}` : ' hidden>'}</p>`;
}

const invalid = (error?: string) => (error ? ' aria-invalid="true"' : '');

const req = (f: Field) => (f.required ? '<span class="lw-required" aria-hidden="true"> *</span>' : '');

function autocompleteFor(f: Field): string | undefined {
  if (INPUT[f.type]?.autocomplete) return INPUT[f.type]!.autocomplete;
  if (f.type === 'short_text' && /^(full_?)?name$/.test(f.key)) return 'name';
  if (f.type === 'short_text' && /company|organi[sz]ation/.test(f.key)) return 'organization';
  return undefined;
}

function choice(id: string, f: Field, type: 'radio' | 'checkbox', options: Array<{ value: string; label: string }>, extraClass = '', value: unknown = f.default, error?: string) {
  const items = options
    .map(
      (o, i) =>
        `<label class="lw-choice"><input type="${type}" name="${esc(f.key)}" id="${id}-${i}" value="${esc(o.value)}" data-lw-input="${esc(f.key)}"${attr('checked', value !== undefined && value !== null && (Array.isArray(value) ? value.map(String).includes(o.value) : String(value) === o.value))}${invalid(error)}> <span>${esc(o.label)}</span></label>`
    )
    .join('');
  // aria-required is only allowed on a radio group, not on a plain fieldset of checkboxes
  const required = type === 'radio' ? `${' role="radiogroup"'}${attr('aria-required', f.required ? 'true' : '')}` : '';
  return `<fieldset class="lw-fieldset${extraClass}" aria-describedby="${described(id, f)}"${required}><legend>${esc(f.label ?? f.key)}${req(f)}</legend><div class="lw-choices">${items}</div>${helpAndError(id, f, error)}</fieldset>`;
}

const range = (lo: number, hi: number) => Array.from({ length: Math.max(0, hi - lo + 1) }, (_, i) => lo + i);

function scale(id: string, f: Field, lo: number, hi: number, value: unknown, error?: string) {
  const opts = range(lo, hi).map((n) => ({ value: String(n), label: String(n) }));
  const labels = f.labels?.min || f.labels?.max ? `<p class="lw-scale-labels" aria-hidden="true"><span>${esc(f.labels?.min ?? '')}</span><span>${esc(f.labels?.max ?? '')}</span></p>` : '';
  const html = choice(id, f, 'radio', opts, ` lw-scale lw-scale--${f.type}`, value, error);
  return labels ? html.replace('</div>', `</div>${labels}`) : html;
}

/**
 * One field's markup (inputs carry `data-lw-input="<key>"`; parts of name and address `data-lw-part`), with its
 * value (else its default) and error, for a form shown again after a submit without JavaScript.
 */
export function fieldHtml(f: Field, opts: FormHtmlOptions = {}, value: unknown = f.default, error?: string): string {
  const id = `${opts.idPrefix ?? 'lw'}-${f.key}`;
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const label = esc(f.label ?? f.key);
  switch (f.type) {
    case 'heading':
      return `<h3 class="lw-heading">${esc(f.text ?? f.label ?? '')}</h3>`;
    case 'section':
      return `<h3 class="lw-section">${esc(f.label ?? f.text ?? '')}</h3>${f.text && f.label ? `<p class="lw-help">${esc(f.text)}</p>` : ''}`;
    case 'statement':
      return `<p class="lw-statement">${esc(f.text ?? f.label ?? '')}</p>`;
    case 'hidden':
      return '';
    case 'calculation':
      return `<p class="lw-label" id="${id}-label">${label}</p><output class="lw-output" id="${id}" data-lw-calc="${esc(f.key)}" aria-labelledby="${id}-label" aria-live="polite">–</output>${f.help ? `<p class="lw-help">${esc(f.help)}</p>` : ''}`;
    case 'file': {
      const errorHtml = `<p class="lw-error" id="${id}-error"${error ? `>${esc(error)}` : ' hidden>'}</p>`;
      if (opts.files === 'upload') {
        // A real upload (spec 081). With the script the file travels as soon as it is chosen (form-dom.ts) and the
        // status line says how far it is, then its name and size. Without it the form posts multipart and the
        // input's `name` carries the file. An upload made already is named, never linked: its address is an answer.
        const attached = isFormUpload(value) ? value : null;
        const describedBy = [f.help ? `${id}-help` : '', attached ? `${id}-attached` : '', `${id}-status`, `${id}-error`].filter(Boolean).join(' ');
        return [
          `<label class="lw-label" for="${id}">${label}${req(f)}</label>`,
          `<input type="file" id="${id}" name="${esc(f.key)}" class="lw-file" data-lw-upload="${esc(f.key)}"${attr('accept', f.accept?.join(','))}${attr('aria-required', f.required ? 'true' : '')} aria-describedby="${describedBy}"${invalid(error)}>`,
          attached ? `<p class="lw-note" id="${id}-attached" data-lw-upload-attached>Attached: ${esc(fileLabel(attached))}. Choose another file to replace it.</p>` : '',
          `<div class="lw-upload"><p class="lw-upload__status" id="${id}-status" data-lw-upload-status aria-live="polite"></p>`,
          `<progress class="lw-upload__progress" data-lw-upload-progress max="100" value="0" aria-label="Upload progress" hidden></progress>`,
          `<button type="button" class="button button--secondary lw-upload__remove" data-lw-upload-remove="${esc(f.key)}" hidden>Remove<span class="visually-hidden"> the file for ${label}</span></button></div>`,
          f.help ? `<p class="lw-help" id="${id}-help">${esc(f.help)}</p>` : '',
          errorHtml,
        ].join('');
      }
      if (opts.files === 'demo') {
        // Demonstration: a real picker whose file stays in the browser. No `name`, so a form post never carries it
        // (and the form is not multipart); no `data-lw-input`, so the script never reads it. A required one still
        // can't be sent: the API takes only a real upload.
        const note = f.required ? `${FILE_DEMO_NOTE} ${FILE_DEMO_BLOCKED}` : FILE_DEMO_NOTE;
        return `<label class="lw-label" for="${id}">${label}${req(f)}</label><input type="file" id="${id}" class="lw-file" data-lw-file="${esc(f.key)}"${attr('accept', f.accept?.join(','))} aria-describedby="${id}-note ${id}-error"><p class="lw-note" id="${id}-note"${error ? ' hidden' : ''}>${esc(note)}</p>${errorHtml}`;
      }
      // No control: the note says why. A required one can't be answered, so the form can't be sent from here; when
      // Send is refused for it, the error takes the note's place (form-dom.ts does the same in the browser).
      const note = f.required ? FILE_BLOCKED : opts.fileNote ?? FILE_NOTE;
      return `<p class="lw-label" id="${id}" tabindex="-1">${label}${req(f)}</p><p class="lw-note" id="${id}-note"${error ? ' hidden' : ''}>${esc(note)}</p>${errorHtml}`;
    }
    case 'long_text':
      return `<label class="lw-label" for="${id}">${label}${req(f)}</label><textarea id="${id}" name="${esc(f.key)}" rows="5" data-lw-input="${esc(f.key)}"${attr('required', f.required)}${attr('placeholder', f.placeholder)}${attr('maxlength', f.validation?.max_length)}${invalid(error)} aria-describedby="${described(id, f)}">${esc(text)}</textarea>${helpAndError(id, f, error)}`;
    case 'single_choice':
      return choice(id, f, 'radio', f.options ?? [], '', value, error);
    case 'multi_choice':
      return choice(id, f, 'checkbox', f.options ?? [], '', value, error);
    case 'yes_no':
      return choice(id, f, 'radio', [
        { value: 'true', label: 'Yes' },
        { value: 'false', label: 'No' },
      ], ' lw-yesno', value, error);
    case 'rating':
      return scale(id, f, 1, f.max ?? 5, value, error);
    case 'nps':
      return scale(id, f, 0, 10, value, error);
    case 'scale':
      return scale(id, f, f.min ?? 1, f.max ?? 10, value, error);
    case 'dropdown': {
      const options = (f.options ?? []).map((o) => `<option value="${esc(o.value)}"${attr('selected', String(value ?? '') === o.value)}>${esc(o.label)}</option>`).join('');
      return `<label class="lw-label" for="${id}">${label}${req(f)}</label><select id="${id}" name="${esc(f.key)}" data-lw-input="${esc(f.key)}"${attr('required', f.required)}${invalid(error)} aria-describedby="${described(id, f)}"><option value="">${esc(f.placeholder ?? 'Choose…')}</option>${options}</select>${helpAndError(id, f, error)}`;
    }
    case 'consent':
      return `<div class="lw-consent"><label class="lw-choice" for="${id}"><input type="checkbox" id="${id}" name="${esc(f.key)}" value="true" data-lw-input="${esc(f.key)}"${attr('required', f.required)}${attr('checked', value === true || value === 'true')}${invalid(error)} aria-describedby="${described(id, f)}"> <span>${label}${req(f)}</span></label>${helpAndError(id, f, error)}</div>`;
    case 'name':
    case 'address': {
      const isName = f.type === 'name';
      const parts = f.parts?.length ? f.parts : isName ? ['first', 'last'] : ADDRESS_PARTS;
      const labels = isName ? NAME_LABELS : ADDRESS_LABELS;
      const auto = isName ? NAME_AUTOCOMPLETE : ADDRESS_AUTOCOMPLETE;
      const partValues = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
      const inputs = parts
        .map(
          (p) =>
            `<div class="lw-part lw-part--${esc(p)}"><label class="lw-sublabel" for="${id}-${esc(p)}">${esc(labels[p] ?? p)}</label><input type="text" id="${id}-${esc(p)}" name="${esc(f.key)}.${esc(p)}" data-lw-input="${esc(f.key)}" data-lw-part="${esc(p)}"${attr('autocomplete', auto[p])}${attr('value', typeof partValues[p] === 'string' ? partValues[p] : '')}${invalid(error)}></div>`
        )
        .join('');
      return `<fieldset class="lw-fieldset lw-${f.type}" aria-describedby="${described(id, f)}"><legend>${label}${req(f)}</legend><div class="lw-parts">${inputs}</div>${helpAndError(id, f, error)}</fieldset>`;
    }
    default: {
      const input = INPUT[f.type] ?? INPUT.short_text!;
      const v = f.validation ?? {};
      return `<label class="lw-label" for="${id}">${label}${req(f)}</label><input id="${id}" name="${esc(f.key)}" type="${input.type}" data-lw-input="${esc(f.key)}"${attr('inputmode', input.inputmode)}${attr('autocomplete', autocompleteFor(f))}${attr('required', f.required)}${attr('placeholder', f.placeholder)}${attr('maxlength', v.max_length)}${attr('value', text)}${invalid(error)} aria-describedby="${described(id, f)}">${helpAndError(id, f, error)}`;
    }
  }
}

const WIDTHS = new Set(['full', 'half', 'third', 'two_thirds', 'quarter', 'three_quarters']);

/** The form state a flash describes (the step it was on, the values and errors), else a fresh one. */
export function flashState(form: SiteForm, flash?: FormFlash | null): FormState {
  const base = initialState(form.definition, flash?.hidden ?? {}, form.files);
  if (!flash) return base;
  const ids = new Set(layoutSteps(form.definition).map((s) => s.id));
  const history = (flash.history ?? []).filter((h) => ids.has(h));
  return { ...base, history: history.length ? history : base.history, answers: { ...base.answers, ...(flash.answers ?? {}) }, errors: flash.errors ?? {} };
}

/**
 * What is inside the ending: the title, then its rich text when there is some (spec 080; otherwise the plain
 * message), then its button. This is where the rich text reaches a page (the server's markup, and `innerHTML` in
 * the browser), so it goes through `sanitizeEndingBody` of `@loomwork-cms/forms` here, whatever the route did: the
 * shared allowlist, with no dependencies, safe in the browser. The server has passed it through the site's own
 * sanitizer already (`safeEnding`). Its headings are h3 and h4, under the title's h2. A link or button that leaves
 * the site gets rel="noopener noreferrer"; the button is refused unless it is http(s) or a path on this site.
 * An ending that belongs on a page of the site (spec 080 step 2) and is shown in place all the same (no JavaScript,
 * or no session storage) ends with a link to that page.
 */
export function endingInnerHtml(ending?: { title?: string; message?: string; body_html?: string | null; button?: unknown; page?: unknown } | null): string {
  const button = endingButton(ending?.button);
  const body = typeof ending?.body_html === 'string' ? sanitizeEndingBody(ending.body_html).trim() : '';
  const page = endingPage(ending?.page);
  return [
    `<h2 data-lw-ending-title>${esc(ending?.title ?? '')}</h2>`,
    body ? `<div class="lw-ending__body" data-lw-ending-body>${body}</div>` : `<p data-lw-ending-message>${esc(ending?.message ?? '')}</p>`,
    button ? `<p class="lw-ending__actions"><a class="button button--primary" data-lw-ending-button href="${esc(button.url)}"${isOutbound(button.url) ? ' rel="noopener noreferrer"' : ''}>${esc(button.label)}</a></p>` : '',
    page ? `<p class="lw-ending__continue"><a data-lw-ending-continue href="${esc(page.path)}">${page.title ? `Continue to ${esc(page.title)}` : 'Continue'}</a></p>` : '',
  ].join('');
}

/**
 * The whole form: steps (each a group, all but the current one hidden until the script runs), a progress line, Back
 * and Next, the honeypot, a place for the Turnstile widget, a live status region and the ending. It posts (never
 * GETs) to the site's form route, so it also works before the script has loaded or without JavaScript
 * (`form-native.ts`); `opts.flash` shows the result of such a submit.
 */
export function formHtml(form: SiteForm, opts: FormHtmlOptions = {}): string {
  const p = opts.idPrefix ?? `lw-${form.key}`;
  const files: FormFilesMode = opts.files ?? form.files ?? 'off';
  const o = { ...opts, idPrefix: p, files };
  const def: FormDefinition = form.definition;
  // a form that uploads files posts them as multipart when the script is not there to do it
  const multipart = files === 'upload' && def.fields.some((f) => f.type === 'file' && !f.admin_only);
  const byKey = new Map(def.fields.map((f) => [f.key, f]));
  const steps = layoutSteps(def);
  const multi = steps.length > 1;
  const flash = opts.flash ?? null;
  const state = flashState(form, flash);
  const current = state.history[state.history.length - 1] ?? steps[0]?.id;
  const stepsHtml = steps
    .map((s, i) => {
      const fields = s.fields
        .map((k) => byKey.get(k))
        .filter((f): f is Field => !!f && f.type !== 'hidden' && !f.admin_only)
        .map((f) => `<div class="lw-field lw-field--${esc(f.type)} lw-w-${WIDTHS.has(f.width ?? '') ? f.width : 'full'}" data-lw-field="${esc(f.key)}">${fieldHtml(f, o, state.answers[f.key], state.errors[f.key])}</div>`)
        .join('');
      const title = s.title ? `<h3 class="lw-step-title" id="${p}-step-${esc(s.id)}-title" tabindex="-1">${esc(s.title)}</h3>` : '';
      const description = s.description ? `<p class="lw-help">${esc(s.description)}</p>` : '';
      const shown = s.id === current || (!current && i === 0);
      return `<div class="lw-step" role="group" data-lw-step="${esc(s.id)}"${s.title ? ` aria-labelledby="${p}-step-${esc(s.id)}-title"` : ` aria-label="Step ${i + 1}"`}${shown ? '' : ' hidden'}>${title}${description}<div class="lw-grid">${fields}</div></div>`;
    })
    .join('');
  const closed = form.settings.closed;
  const { current: n, total } = multi ? progress(state) : { current: 1, total: 1 };
  const last = !multi || n >= total;
  const errorLinks = Object.entries(state.errors)
    // errors of fields without a control are in the message (`alertMessage`): there is nothing to link to
    .filter(([k]) => hasControl(byKey.get(k), files))
    .map(([k, m]) => `<li><a href="#${p}-${esc(k)}">${esc(byKey.get(k)!.label ?? k)}: ${esc(m)}</a></li>`)
    .join('');
  const alert = flash?.message ? `${esc(flash.message)}${errorLinks ? `<ul class="lw-alert__list">${errorLinks}</ul>` : ''}` : '';
  const ending = flash?.ending;
  const action = opts.action ?? `/api/forms/${encodeURIComponent(form.key)}`;
  return [
    // the result of a submit without JavaScript is linked by id (#…-alert, #…-ending): clear of a sticky header
    `<form class="lw-form" id="${p}-form" style="scroll-margin-top:8rem" data-lw-form="${esc(form.key)}" method="post" action="${esc(action)}"${multipart ? ' enctype="multipart/form-data"' : ''} novalidate${multi ? ' data-lw-multi' : ''}${ending ? ' hidden' : ''}>`,
    multi ? `<p class="lw-progress" data-lw-progress aria-live="polite"><span data-lw-progress-text>Step ${n} of ${total}</span><span class="lw-progress__bar" aria-hidden="true"><span data-lw-progress-bar style="width:${Math.round((n / total) * 100)}%"></span></span></p>` : '',
    `<div class="lw-alert" id="${p}-alert" style="scroll-margin-top:8rem" role="alert" tabindex="-1" data-lw-alert${alert ? `>${alert}` : ' hidden>'}</div>`,
    closed ? `<p class="lw-closed">${esc(form.settings.closed_message || 'This form is closed.')}</p>` : stepsHtml,
    `<div class="lw-hp" aria-hidden="true"><label>Leave this empty <input type="text" name="website" tabindex="-1" autocomplete="off" data-lw-honeypot></label></div>`,
    `<input type="hidden" name="${STATE_FIELD}" value="${esc(nativeStateValue(form, flash && !ending ? { ...flash, history: state.history, answers: state.answers } : null))}">`,
    multipart && flash?.files && !ending ? `<input type="hidden" name="${FILES_FIELD}" value="${esc(flash.files)}">` : '',
    `<input type="hidden" name="${RETURN_FIELD}" value="${esc(opts.returnTo ?? defaultReturnPath(form.key))}">`,
    // Reserve space so the spam-check widget does not shift the submit button when it appears.
    `<div class="lw-turnstile" data-lw-turnstile hidden style="min-height:4.5rem"></div>`,
    closed
      ? ''
      : `<div class="lw-actions">${multi ? '<button type="button" class="button button--secondary" data-lw-back hidden>Back</button>' : ''}<button type="submit" class="button button--primary" data-lw-next>${last ? esc(opts.submitLabel ?? 'Send') : 'Next'}</button></div>`,
    `<p class="lw-status" role="status" aria-live="polite" data-lw-status></p>`,
    `</form>`,
    `<div class="lw-ending" id="${p}-ending" style="scroll-margin-top:8rem" data-lw-ending tabindex="-1"${ending ? '' : ' hidden'}>${endingInnerHtml(ending)}</div>`,
  ].join('');
}
