/**
 * Drives a form rendered by `formHtml` in the browser: one step at a time with progress, Back and Next (Enter
 * continues), conditional fields, calculations, per-step validation with errors linked to their fields and focus on
 * the first one, the Turnstile widget on the last step, view and start events, and the submit through the site's
 * own routes (`/api/forms/<key>`), so no key reaches the browser. Framework-neutral DOM code. It prevents the
 * native submit; until it runs, the form posts to the same route without JavaScript (`form-native.ts`).
 */
import type { FormEnding } from '@loomwork-cms/client';
import type { Field } from '@loomwork-cms/forms';
import { endingInnerHtml, flashState, formHtml, type FormHtmlOptions } from './form-html';
import { storeResult } from './form-result';
import {
  alertMessage,
  calculations,
  currentStep,
  endingView,
  goBack,
  goNext,
  hiddenFromQuery,
  initialState,
  isLastStep,
  progress,
  setAnswer,
  shownOnStep,
  submission,
  withServerErrors,
  type FormState,
  type SiteForm,
} from './forms';
import { validateStep } from '@loomwork-cms/forms';

export interface MountOptions extends FormHtmlOptions {
  /** Base of the site's form routes (default `/api/forms`). */
  endpoint?: string;
  /** Cloudflare Turnstile site key (public). The widget script loads only when this is set. */
  turnstileSiteKey?: string | null;
  /** Analytics hook (see analytics.ts): form_viewed, form_started, form_submitted. */
  track?: (event: string, props?: Record<string, unknown>) => void;
  /** Re-fetch the form on mount for a fresh started token (and any change since the page was built). Default true. */
  refresh?: boolean;
}

declare global {
  interface Window {
    turnstile?: {
      render(el: HTMLElement, o: Record<string, unknown>): string;
      reset(id?: string): void;
    };
  }
}

const TURNSTILE_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let turnstileLoading: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  turnstileLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = TURNSTILE_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Turnstile failed to load'));
    document.head.appendChild(s);
  });
  return turnstileLoading;
}

/** Read a field's current value from the DOM. */
function readValue(root: HTMLElement, f: Field): unknown {
  const inputs = [...root.querySelectorAll<HTMLInputElement>(`[data-lw-input="${CSS.escape(f.key)}"]`)];
  if (!inputs.length) return undefined;
  switch (f.type) {
    case 'multi_choice':
      return inputs.filter((i) => i.checked).map((i) => i.value);
    case 'consent':
      return inputs[0]!.checked;
    case 'name':
    case 'address':
      return Object.fromEntries(inputs.map((i) => [i.dataset.lwPart!, i.value]));
    default: {
      if (inputs[0]!.type === 'radio') return inputs.find((i) => i.checked)?.value;
      return inputs[0]!.value;
    }
  }
}

/** Mount a form into `root`: renders it if empty, then wires it up. Returns a cleanup function. */
export function mountForm(root: HTMLElement, initial: SiteForm, opts: MountOptions = {}): () => void {
  const endpoint = (opts.endpoint ?? '/api/forms').replace(/\/+$/, '');
  let form = initial;
  let state: FormState;
  let started = false;
  let turnstileId: string | null = null;
  let turnstileToken = '';
  let busy = false;
  const track = opts.track ?? (() => {});
  const ac = new AbortController();
  const q = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
  const fieldByKey = () => new Map(form.definition.fields.map((f) => [f.key, f]));

  const post = (path: string, body: unknown) =>
    fetch(`${endpoint}/${encodeURIComponent(form.key)}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ac.signal,
    });

  function render() {
    root.innerHTML = formHtml(form, { ...opts, flash: null });
    state = initialState(form.definition, hiddenFromQuery(form.definition, location.search), form.demo_files);
    sync();
  }

  function stepEls() {
    return [...root.querySelectorAll<HTMLElement>('[data-lw-step]')];
  }

  /** Show the current step and its visible fields, errors, progress, buttons and calculations. */
  function sync(focus: 'step' | 'error' | null = null) {
    const step = currentStep(state);
    const shown = new Set(shownOnStep(state));
    for (const el of stepEls()) el.hidden = el.dataset.lwStep !== step;
    const current = stepEls().find((el) => el.dataset.lwStep === step);
    for (const el of current?.querySelectorAll<HTMLElement>('[data-lw-field]') ?? []) el.hidden = !shown.has(el.dataset.lwField!);
    for (const [key, f] of fieldByKey()) {
      const err = root.querySelector<HTMLElement>(`#${CSS.escape(`${opts.idPrefix ?? `lw-${form.key}`}-${key}`)}-error`);
      const message = state.errors[key];
      if (err) {
        err.textContent = message ?? '';
        err.hidden = !message;
      }
      // a file field has no control: its error takes the place of its note
      const note = f.type === 'file' ? root.querySelector<HTMLElement>(`#${CSS.escape(`${opts.idPrefix ?? `lw-${form.key}`}-${key}`)}-note`) : null;
      if (note) note.hidden = !!message;
      for (const input of root.querySelectorAll<HTMLElement>(`[data-lw-input="${CSS.escape(key)}"]`)) {
        if (message) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      }
      if (f.type === 'calculation') {
        const out = q(`[data-lw-calc="${CSS.escape(key)}"]`);
        const v = calculations(state)[key];
        if (out) out.textContent = v === undefined ? '–' : String(v);
      }
    }
    const last = isLastStep(state);
    const multi = stepEls().length > 1;
    const back = q<HTMLButtonElement>('[data-lw-back]');
    if (back) {
      // Not on the first step. Inline too: a theme's `.button { display: … }` would otherwise show a [hidden] button.
      back.hidden = state.history.length < 2;
      back.style.display = back.hidden ? 'none' : '';
    }
    const next = q<HTMLButtonElement>('[data-lw-next]');
    if (next) next.textContent = last ? opts.submitLabel ?? 'Send' : 'Next';
    if (multi) {
      const { current: n, total } = progress(state);
      const text = q('[data-lw-progress-text]');
      if (text) text.textContent = `Step ${n} of ${total}`;
      const bar = q('[data-lw-progress-bar]');
      if (bar) bar.style.width = `${Math.round((n / total) * 100)}%`;
    }
    const ts = q('[data-lw-turnstile]');
    const wantTurnstile = !!opts.turnstileSiteKey && form.settings.turnstile !== false && last && !form.settings.closed;
    if (ts) ts.hidden = !wantTurnstile;
    if (wantTurnstile && ts && turnstileId === null) {
      turnstileId = '';
      loadTurnstile()
        .then(() => {
          // the form may have been re-rendered while the script loaded
          if (!ts.isConnected) {
            turnstileId = null;
            sync();
            return;
          }
          turnstileId = window.turnstile!.render(ts, {
            sitekey: opts.turnstileSiteKey,
            theme: 'auto',
            callback: (t: string) => (turnstileToken = t),
            'expired-callback': () => (turnstileToken = ''),
            'error-callback': () => (turnstileToken = ''),
          });
        })
        .catch(() => alert('The spam check could not load. Please check your connection and reload the page.'));
    }
    if (focus === 'error') {
      // the first error with a control; when none has one (a file field, an error for a field the page does not
      // show), the alert, which then says what is wrong
      const keys = Object.keys(state.errors);
      const inputOf = (k: string) => root.querySelector<HTMLElement>(`[data-lw-input="${CSS.escape(k)}"]`);
      const input = [...keys.filter((k) => shown.has(k)), ...keys].map(inputOf).find(Boolean);
      const said = q('[data-lw-alert]');
      (input ?? (said && !said.hidden ? said : null))?.focus();
    } else if (focus === 'step' && current) {
      const target = current.querySelector<HTMLElement>('.lw-step-title') ?? current.querySelector<HTMLElement>('[data-lw-input]');
      target?.focus();
    }
  }

  function alert(message: string) {
    const el = q('[data-lw-alert]');
    if (!el) return;
    el.textContent = message;
    el.hidden = !message;
  }

  function status(message: string) {
    const el = q('[data-lw-status]');
    if (el) el.textContent = message;
  }

  function readAll() {
    for (const f of form.definition.fields) {
      if (f.type === 'hidden' || f.type === 'calculation') continue;
      const v = readValue(root, f);
      if (v !== undefined) state = { ...state, answers: { ...state.answers, [f.key]: v } };
    }
  }

  function onInput(e: Event) {
    const t = e.target as HTMLElement;
    const key = t.dataset?.lwInput;
    if (!key) return;
    const f = fieldByKey().get(key);
    if (!f) return;
    state = setAnswer(state, key, readValue(root, f));
    if (!started && !form.legacy) {
      started = true;
      void post('/events', { type: 'start' }).catch(() => {});
      track('form_started', { form: form.key });
    }
    sync();
  }

  /** Inline validation on blur: show this field's error next to it (aria-describedby already points at it). */
  function onBlur(e: Event) {
    const t = e.target as HTMLElement;
    const key = t.dataset?.lwInput;
    if (!key) return;
    const f = fieldByKey().get(key);
    if (!f) return;
    state = setAnswer(state, key, readValue(root, f));
    const stepErrors = validateStep(state.def, currentStep(state), state.answers, state.hidden);
    const message = stepErrors[key];
    const errors = { ...state.errors };
    if (message) errors[key] = message;
    else delete errors[key];
    state = { ...state, errors };
    sync();
  }

  async function onSubmit(e: Event) {
    e.preventDefault();
    if (busy || form.settings.closed) return;
    readAll();
    alert('');
    const { state: nextState, done } = goNext(state);
    state = nextState;
    if (!done) {
      const invalid = Object.keys(state.errors).length > 0;
      // errors show at their fields; one without a control (a required file field) is said here, or Send would do nothing
      if (invalid) alert(alertMessage(state.def, state.errors));
      sync(invalid ? 'error' : 'step');
      return;
    }
    if (opts.turnstileSiteKey && form.settings.turnstile !== false && !turnstileToken) {
      alert('Please complete the spam check before sending.');
      return;
    }
    busy = true;
    const next = q<HTMLButtonElement>('[data-lw-next]');
    if (next) next.disabled = true;
    status('Sending…');
    try {
      const res = await post('', submission(state, {
        page_url: location.href.split('#')[0],
        started_token: form.started_token,
        turnstile_token: turnstileToken,
        website: q<HTMLInputElement>('[data-lw-honeypot]')?.value ?? '',
        legacy: form.legacy,
      }));
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; errors?: Record<string, string>; ending?: Partial<FormEnding> | null };
      if (res.ok && body.ok) {
        track('form_submitted', { form: form.key });
        // the site's own route has sanitized the ending's rich text; `endingInnerHtml` applies the allowlist again
        const ending = endingView(state, body.ending);
        if (ending.redirect_url && /^https?:\/\//i.test(ending.redirect_url)) {
          location.assign(ending.redirect_url);
          return;
        }
        // an ending for a page of the site (spec 080 step 2): kept for this visit, shown there once. Where it
        // cannot be kept (no session storage), it is shown here, with a link to the page
        if (ending.page && storeResult(ending, ending.page)) {
          location.assign(ending.page.path);
          return;
        }
        const formEl = q('form');
        if (formEl) formEl.hidden = true;
        const end = q('[data-lw-ending]');
        if (end) {
          end.innerHTML = endingInnerHtml(ending);
          end.hidden = false;
          end.focus();
        }
        status('');
        return;
      }
      if (res.status === 422 && body.errors && Object.keys(body.errors).length) {
        state = withServerErrors(state, body.errors);
        alert(alertMessage(state.def, state.errors, body.message ?? 'Please correct the highlighted answers.'));
        sync('error');
      } else {
        alert(body.message ?? 'Your message could not be sent. Please try again.');
      }
      status('');
      if (turnstileId && window.turnstile) {
        window.turnstile.reset(turnstileId);
        turnstileToken = '';
      }
    } catch {
      alert('Your message could not be sent. Please check your connection and try again.');
      status('');
    } finally {
      busy = false;
      if (next) next.disabled = false;
    }
  }

  function onClick(e: Event) {
    if (!(e.target as HTMLElement).closest('[data-lw-back]')) return;
    readAll();
    state = goBack(state);
    alert('');
    sync('step');
  }

  if (!root.querySelector('[data-lw-form]')) render();
  else {
    // after a submit without JavaScript, carry on from the step, values and errors the page shows
    state = opts.flash ? flashState(form, opts.flash) : initialState(form.definition, hiddenFromQuery(form.definition, location.search), form.demo_files);
    sync();
  }
  root.addEventListener('input', onInput, { signal: ac.signal });
  root.addEventListener('change', onInput, { signal: ac.signal });
  root.addEventListener('focusout', onBlur, { signal: ac.signal });
  root.addEventListener('submit', onSubmit, { signal: ac.signal });
  root.addEventListener('click', onClick, { signal: ac.signal });

  if (!form.legacy) void post('/events', { type: 'view' }).catch(() => {});
  track('form_viewed', { form: form.key });

  if (opts.refresh !== false) {
    fetch(`${endpoint}/${encodeURIComponent(form.key)}`, { signal: ac.signal, headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { form?: SiteForm } | null) => {
        const fresh = body?.form;
        if (!fresh) return;
        const changed = JSON.stringify(fresh.definition) !== JSON.stringify(form.definition) || fresh.legacy !== form.legacy || !!fresh.demo_files !== !!form.demo_files || JSON.stringify(fresh.settings) !== JSON.stringify(form.settings);
        form = fresh;
        if (changed && !started && !opts.flash) {
          turnstileId = turnstileId === '' ? '' : null;
          turnstileToken = '';
          render();
        }
      })
      .catch(() => {});
  }

  return () => ac.abort();
}
