<script lang="ts">
  /**
   * Renders a CMS form with the shared engine (@loomwork-cms/forms via #lib/loomwork/forms): one page or step by
   * step with progress, Back and Next (Enter continues), conditional fields, calculations, Turnstile on the
   * last step and the ending from the API. Posts to this site's /api/forms/<key>/submit, never to the CMS.
   * The form also posts there before the script runs (or without JavaScript): the route redirects back to this page
   * with the result, which the page's server puts in `form.native` (#lib/loomwork/form-native).
   */
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import {
    advance,
    alertMessage,
    answer,
    back,
    calculations,
    currentStep,
    endingBodyHtml,
    endingButton,
    endingView,
    fieldError,
    fileFields,
    FILE_UPLOADING,
    isLastStep,
    isOutbound,
    postSubmission,
    progress,
    sendFormEvent,
    stepFields,
    submission,
    submitPath,
    touchField,
    withServerErrors,
    type EndingView,
    type FormPayload,
  } from '#lib/loomwork/forms';
  import { endingPage, storeResult } from '#lib/loomwork/form-result';
  import { FILES_FIELD, flashState, nativeStateValue, RETURN_FIELD, STATE_FIELD } from '#lib/loomwork/form-native';
  import FormField from './FormField.svelte';

  let {
    form,
    query = {},
    turnstileSiteKey,
    heading,
    intro,
    note,
  }: { form: FormPayload; query?: Record<string, string>; turnstileSiteKey?: string; heading?: string; intro?: string; note?: string } = $props();

  const def = $derived(form.definition);
  let fs = $state(untrack(() => flashState(form, query)));
  const fields = $derived(stepFields(def, fs));
  const step = $derived(currentStep(def, fs));
  const last = $derived(isLastStep(def, fs));
  const multi = $derived(def.layout !== 'single');
  const pos = $derived(progress(def, fs));
  const calc = $derived(calculations(def, fs));
  const useTurnstile = $derived(!!turnstileSiteKey && form.settings.turnstile);
  const headingId = $derived(`lwf-${form.key}-title`);
  let website = $state('');
  let token = $state('');
  let sending = $state(false);
  let message = $state(untrack(() => form.native?.flash?.message ?? ''));
  // The ending's rich text (`body_html`) comes from this site's server, which passes it through `sanitizeEndingHtml`:
  // in the signed flash after a submit without JavaScript, or in the route's answer. `endingBody` is what {@html}
  // receives: the shared allowlist applied once more, right at the sink, whatever the route did.
  let ending: EndingView | null = $state(
    untrack(() => {
      const e = form.native?.flash?.ending;
      const page = endingPage(e?.page);
      return e ? { title: e.title ?? 'Thank you', message: e.message ?? '', body_html: e.body_html ?? null, button: endingButton(e.button), ...(page && { page }) } : null;
    })
  );
  const endingBody = $derived(endingBodyHtml(ending?.body_html));
  // Back works only with the script; until then the form steps forward through the server
  let mounted = $state(false);
  let root: HTMLElement | undefined = $state();
  let turnstileEl: HTMLElement | undefined = $state();
  let widget: { reset(): void; remove(): void } | undefined;
  let analytics: typeof import('#lib/loomwork/analytics-browser') | undefined;

  const track = (event: string) => analytics?.track(event, { form: form.key });

  onMount(async () => {
    mounted = true;
    // Funnel counters exist for CMS forms only, not the built-in contact form.
    if (!form.legacy) sendFormEvent(form.key, 'view');
    analytics = await import('#lib/loomwork/analytics-browser');
    track('form_view');
  });
  onDestroy(() => widget?.remove());

  $effect(() => {
    const el = turnstileEl;
    if (!el || !useTurnstile || !last) return;
    let gone = false;
    import('#lib/loomwork/turnstile')
      .then(({ renderTurnstile }) => renderTurnstile(el, turnstileSiteKey!, (t) => (token = t)))
      .then((w) => {
        if (gone) w.remove();
        else widget = w;
      })
      .catch(() => (message = 'The spam check could not load. Please allow challenges.cloudflare.com, or email us instead.'));
    return () => {
      gone = true;
      widget?.remove();
      widget = undefined;
      token = '';
    };
  });

  function set(key: string, value: unknown) {
    const first = !fs.started;
    fs = answer(fs, key, value);
    if (first) {
      if (!form.legacy) sendFormEvent(form.key, 'start');
      track('form_start');
    }
  }

  // Files (spec 081): where the site takes them, a form with a file field posts as multipart without the script;
  // with it, each file field uploads on its own, and Send waits for uploads that are still travelling.
  const filesMode = $derived(form.files ?? 'off');
  const takesFiles = $derived(filesMode === 'upload' && fileFields(def).length > 0);
  let uploading: string[] = $state([]);
  function onUploading(key: string, busy: boolean) {
    uploading = busy ? [...uploading.filter((k) => k !== key), key] : uploading.filter((k) => k !== key);
    if (!busy && !uploading.length && message === FILE_UPLOADING) message = '';
  }
  function onFileRefused(key: string, text: string) {
    fs = fieldError(fs, key, text);
  }

  function onBlur(key: string) {
    fs = touchField(def, fs, key);
  }

  async function focusField(key: string) {
    await tick();
    const el = root?.querySelector<HTMLElement>(
      `[data-field="${key}"] input:not([type=hidden]), [data-field="${key}"] select, [data-field="${key}"] textarea, [data-field="${key}"] fieldset`
    );
    // a field without a control (a file field): the message above the form says what is wrong
    (el ?? root?.querySelector<HTMLElement>('.form-message'))?.focus();
  }

  async function focusStep() {
    await tick();
    root?.querySelector<HTMLElement>('.form-step-title, .form-progress')?.focus();
  }

  function goBack() {
    fs = back(fs);
    message = '';
    focusStep();
  }

  async function onsubmit(e: SubmitEvent) {
    e.preventDefault();
    if (sending) return;
    // Send (and Next) wait for a file that is still travelling
    if (uploading.length) {
      message = FILE_UPLOADING;
      await tick();
      root?.querySelector<HTMLElement>('.form-message')?.focus();
      return;
    }
    message = '';
    const r = advance(def, fs);
    fs = r.state;
    if (r.type === 'invalid') {
      // errors show at their fields; one without a control (a required file field) is said above the form
      message = alertMessage(def, r.state.errors, '', filesMode);
      return focusField(r.focus);
    }
    if (r.type === 'step') return focusStep();
    if (useTurnstile && !token) {
      message = 'Please complete the spam check before sending.';
      return;
    }
    sending = true;
    const res = await postSubmission(
      form.key,
      submission(def, fs, {
        page_url: location.href,
        ...(form.started_token && { started_token: form.started_token }),
        ...(token && { turnstile_token: token }),
        website,
        ...(form.legacy && { legacy: true }),
      })
    );
    sending = false;
    if (res.ok) {
      track('form_submit');
      // this site's own route answers: it has sanitized the ending's rich text and checked its button
      const shown = endingView(def, fs, res.ending);
      const url = shown.redirect_url;
      const leaving = !!url && /^https?:\/\//i.test(url);
      // an ending for a page of the site (spec 080 step 2): kept for this visit and shown there once. Where it
      // cannot be kept (no session storage), it is shown here, with a link to the page
      if (!leaving && shown.page && storeResult(shown, shown.page)) {
        location.assign(shown.page.path);
        return;
      }
      ending = shown;
      if (leaving) location.assign(url);
      await tick();
      root?.querySelector<HTMLElement>('.form-ending')?.focus();
      return;
    }
    message = res.message;
    if (res.code === 'TURNSTILE_FAILED') {
      widget?.reset();
      token = '';
    }
    if (res.errors && Object.keys(res.errors).length) {
      const moved = withServerErrors(def, fs, res.errors);
      fs = moved.state;
      message = alertMessage(def, moved.state.errors, res.message, filesMode);
      if (moved.focus) return focusField(moved.focus);
    }
    await tick();
    root?.querySelector<HTMLElement>('.form-message')?.focus();
  }
</script>

<div bind:this={root} class="lw-form" id="lwf-{form.key}" style="scroll-margin-top:8rem" data-form={form.key}>
  {#if heading}<h2 id={headingId}>{heading}</h2>{/if}
  {#if intro}<p>{intro}</p>{/if}
  {#if note}<p class="demo-notice">{note}</p>{/if}
  {#if form.settings.closed}
    <p class="form-closed" role="status">{form.settings.closed_message || 'This form is closed and no longer accepts responses.'}</p>
  {:else if ending}
    <div class="form-ending" role="status" tabindex="-1">
      <h3>{ending.title}</h3>
      {#if endingBody}
        <div class="form-ending__body" data-lw-ending-body>{@html endingBody}</div>
      {:else if ending.message}<p class="pre-line">{ending.message}</p>{/if}
      {#if ending.button}
        <p class="form-ending__actions">
          <a class="button" data-lw-ending-button href={ending.button.url} rel={isOutbound(ending.button.url) ? 'noopener noreferrer' : undefined}>{ending.button.label}</a>
        </p>
      {/if}
      {#if ending.page}
        <p class="form-ending__continue">
          <a data-lw-ending-continue href={ending.page.path}>{ending.page.title ? `Continue to ${ending.page.title}` : 'Continue'}</a>
        </p>
      {/if}
    </div>
  {:else}
    <form class="contact-form" method="post" action={submitPath(form.key)} enctype={takesFiles ? 'multipart/form-data' : undefined} novalidate aria-labelledby={heading ? headingId : undefined} aria-label={heading ? undefined : form.name} {onsubmit}>
      {#if multi}
        <p class="form-progress" tabindex="-1">Step {pos.index} of {pos.total}</p>
        <progress value={pos.index} max={pos.total} aria-hidden="true"></progress>
        {#if step?.title}<h3 class="form-step-title" tabindex="-1">{step.title}</h3>{/if}
        {#if step?.description}<p>{step.description}</p>{/if}
      {/if}
      {#if message}<p class="form-message" role="alert" tabindex="-1">{message}</p>{/if}
      <div class="form-grid">
        {#each fields as field, i (`${field.key}:${i}`)}
          <FormField
            formKey={form.key}
            {field}
            value={fs.answers[field.key]}
            error={fs.errors[field.key]}
            calculated={calc[field.key]}
            files={filesMode}
            enhanced={mounted}
            onupdate={(v) => set(field.key, v)}
            onblur={() => onBlur(field.key)}
            onfail={(text) => onFileRefused(field.key, text)}
            onuploading={(busy) => onUploading(field.key, busy)}
          />
        {/each}
      </div>
      <div class="lw-hp" aria-hidden="true">
        <label>Leave this empty <input bind:value={website} name="website" tabindex="-1" autocomplete="off" /></label>
      </div>
      <input type="hidden" name={STATE_FIELD} value={nativeStateValue(form, fs)} />
      {#if takesFiles && form.native?.files}<input type="hidden" name={FILES_FIELD} value={form.native.files} />{/if}
      <input type="hidden" name={RETURN_FIELD} value={form.native?.returnTo ?? `/forms/${form.key}`} />
      {#if last && useTurnstile}<div bind:this={turnstileEl} class="turnstile" aria-live="polite"></div>{/if}
      <p class="form-actions">
        {#if mounted && fs.history.length}<button type="button" class="button button-secondary" onclick={goBack}>Back</button>{/if}
        <button type="submit" class="button" disabled={sending} aria-busy={sending ? 'true' : undefined} aria-disabled={uploading.length ? 'true' : undefined}>
          {!last ? 'Next' : sending ? 'Sending…' : 'Send'}
        </button>
      </p>
    </form>
  {/if}
</div>
