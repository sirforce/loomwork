<script setup lang="ts">
/**
 * Renders a CMS form with the shared engine (@loomwork-cms/forms via shared/loomwork/forms.ts): one page or
 * step by step with progress, Back and Next (Enter continues), conditional fields, calculations, Turnstile
 * on the last step and the ending from the API. Posts to this site's /api/forms/<key>/submit, never to the CMS.
 * The form also posts there before the script runs (or without JavaScript): the route redirects back to this page
 * with the result, which the page's server puts in `form.native` (shared/loomwork/form-native.ts).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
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
} from '../../shared/loomwork/forms';
import { endingPage, storeResult } from '../../shared/loomwork/form-result';
import { FILES_FIELD, flashState, nativeStateValue, RETURN_FIELD, STATE_FIELD } from '../../shared/loomwork/form-native';
import FormField from './FormField.vue';

const props = defineProps<{
  form: FormPayload;
  query?: Record<string, string>;
  turnstileSiteKey?: string;
  heading?: string;
  intro?: string;
  /** Demo sites: who really receives the message. */
  note?: string;
}>();

const def = computed(() => props.form.definition);
const state = ref(flashState(props.form, props.query ?? {}));
const fields = computed(() => stepFields(def.value, state.value));
const step = computed(() => currentStep(def.value, state.value));
const last = computed(() => isLastStep(def.value, state.value));
const multi = computed(() => def.value.layout !== 'single');
const pos = computed(() => progress(def.value, state.value));
const calc = computed(() => calculations(def.value, state.value));
const website = ref('');
const token = ref('');
const sending = ref(false);
const message = ref(props.form.native?.flash?.message ?? '');
const flashEnding = props.form.native?.flash?.ending;
// The ending's rich text (`body_html`) comes from this site's server, which passes it through `sanitizeEndingHtml`:
// in the signed flash after a submit without JavaScript, or in the route's answer. `endingBody` is what v-html
// receives: the shared allowlist applied once more, right at the sink, whatever the route did.
const ending = ref<EndingView | null>(flashEnding ? { title: flashEnding.title ?? 'Thank you', message: flashEnding.message ?? '', body_html: flashEnding.body_html ?? null, button: endingButton(flashEnding.button), ...(endingPage(flashEnding.page) && { page: endingPage(flashEnding.page)! }) } : null);
const endingBody = computed(() => endingBodyHtml(ending.value?.body_html));
// Back works only with the script; until then the form steps forward through the server
const mounted = ref(false);
const root = ref<HTMLElement | null>(null);
const turnstileEl = ref<HTMLElement | null>(null);
const useTurnstile = computed(() => !!props.turnstileSiteKey && props.form.settings.turnstile);
let widget: { reset(): void; remove(): void } | undefined;
let analytics: typeof import('../../shared/loomwork/analytics-browser') | undefined;
const headingId = `lwf-${props.form.key}-title`;

const track = (event: string) => analytics?.track(event, { form: props.form.key });

onMounted(async () => {
  mounted.value = true;
  // Funnel counters exist for CMS forms only, not the built-in contact form.
  if (!props.form.legacy) sendFormEvent(props.form.key, 'view');
  analytics = await import('../../shared/loomwork/analytics-browser');
  track('form_view');
});
onBeforeUnmount(() => widget?.remove());

watch(
  [last, turnstileEl],
  async () => {
    if (!import.meta.client || !useTurnstile.value || !last.value || !turnstileEl.value || widget) return;
    try {
      const { renderTurnstile } = await import('../../shared/loomwork/turnstile');
      widget = await renderTurnstile(turnstileEl.value, props.turnstileSiteKey!, (t) => (token.value = t));
    } catch {
      message.value = 'The spam check could not load. Please allow challenges.cloudflare.com, or email us instead.';
    }
  },
  { flush: 'post' }
);
watch(last, (isLast) => {
  if (!isLast && widget) {
    widget.remove();
    widget = undefined;
    token.value = '';
  }
});

function set(key: string, value: unknown) {
  const first = !state.value.started;
  state.value = answer(state.value, key, value);
  if (first) {
    if (!props.form.legacy) sendFormEvent(props.form.key, 'start');
    track('form_start');
  }
}

// Files (spec 081): where the site takes them, a form with a file field posts as multipart without the script;
// with it, each file field uploads on its own, and Send waits for uploads that are still travelling.
const filesMode = computed(() => props.form.files ?? 'off');
const takesFiles = computed(() => filesMode.value === 'upload' && fileFields(def.value).length > 0);
const uploading = ref<string[]>([]);
function onUploading(key: string, busy: boolean) {
  uploading.value = busy ? [...uploading.value.filter((k) => k !== key), key] : uploading.value.filter((k) => k !== key);
  if (!busy && !uploading.value.length && message.value === FILE_UPLOADING) message.value = '';
}
function onFileRefused(key: string, text: string) {
  state.value = fieldError(state.value, key, text);
}

function onBlur(key: string) {
  state.value = touchField(def.value, state.value, key);
}

async function focusField(key: string) {
  await nextTick();
  const el = root.value?.querySelector<HTMLElement>(
    `[data-field="${key}"] input:not([type=hidden]), [data-field="${key}"] select, [data-field="${key}"] textarea, [data-field="${key}"] fieldset`
  );
  // a field without a control (a file field): the message above the form says what is wrong
  (el ?? root.value?.querySelector<HTMLElement>('.form-message'))?.focus();
}

async function focusStep() {
  await nextTick();
  root.value?.querySelector<HTMLElement>('.form-step-title, .form-progress')?.focus();
}

function goBack() {
  state.value = back(state.value);
  message.value = '';
  focusStep();
}

async function onSubmit() {
  if (sending.value) return;
  // Send (and Next) wait for a file that is still travelling
  if (uploading.value.length) {
    message.value = FILE_UPLOADING;
    await nextTick();
    root.value?.querySelector<HTMLElement>('.form-message')?.focus();
    return;
  }
  message.value = '';
  const r = advance(def.value, state.value);
  state.value = r.state;
  if (r.type === 'invalid') {
    // errors show at their fields; one without a control (a required file field) is said above the form
    message.value = alertMessage(def.value, r.state.errors, '', filesMode.value);
    return focusField(r.focus);
  }
  if (r.type === 'step') return focusStep();
  if (useTurnstile.value && !token.value) {
    message.value = 'Please complete the spam check before sending.';
    return;
  }
  sending.value = true;
  const res = await postSubmission(
    props.form.key,
    submission(def.value, state.value, {
      page_url: location.href,
      ...(props.form.started_token && { started_token: props.form.started_token }),
      ...(token.value && { turnstile_token: token.value }),
      website: website.value,
      ...(props.form.legacy && { legacy: true }),
    })
  );
  sending.value = false;
  if (res.ok) {
    track('form_submit');
    // this site's own route answers: it has sanitized the ending's rich text and checked its button
    const shown = endingView(def.value, state.value, res.ending);
    const url = shown.redirect_url;
    const leaving = !!url && /^https?:\/\//i.test(url);
    // an ending for a page of the site (spec 080 step 2): kept for this visit and shown there once. Where it cannot
    // be kept (no session storage), it is shown here, with a link to the page
    if (!leaving && shown.page && storeResult(shown, shown.page)) {
      location.assign(shown.page.path);
      return;
    }
    ending.value = shown;
    widget?.remove();
    widget = undefined;
    if (leaving) location.assign(url);
    await nextTick();
    root.value?.querySelector<HTMLElement>('.form-ending')?.focus();
    return;
  }
  message.value = res.message;
  if (res.code === 'TURNSTILE_FAILED') {
    widget?.reset();
    token.value = '';
  }
  if (res.errors && Object.keys(res.errors).length) {
    const moved = withServerErrors(def.value, state.value, res.errors);
    state.value = moved.state;
    message.value = alertMessage(def.value, moved.state.errors, res.message, filesMode.value);
    if (moved.focus) return focusField(moved.focus);
  }
  await nextTick();
  root.value?.querySelector<HTMLElement>('.form-message')?.focus();
}
</script>

<template>
  <div ref="root" class="lw-form" :id="`lwf-${form.key}`" style="scroll-margin-top:8rem" :data-form="form.key">
    <h2 v-if="heading" :id="headingId">{{ heading }}</h2>
    <p v-if="intro">{{ intro }}</p>
    <p v-if="note" class="demo-notice">{{ note }}</p>
    <p v-if="form.settings.closed" class="form-closed" role="status">{{ form.settings.closed_message || 'This form is closed and no longer accepts responses.' }}</p>
    <div v-else-if="ending" class="form-ending" role="status" tabindex="-1">
      <h3>{{ ending.title }}</h3>
      <div v-if="endingBody" class="form-ending__body" data-lw-ending-body v-html="endingBody" />
      <p v-else-if="ending.message" class="pre-line">{{ ending.message }}</p>
      <p v-if="ending.button" class="form-ending__actions">
        <a class="button" data-lw-ending-button :href="ending.button.url" :rel="isOutbound(ending.button.url) ? 'noopener noreferrer' : undefined">{{ ending.button.label }}</a>
      </p>
      <p v-if="ending.page" class="form-ending__continue">
        <a data-lw-ending-continue :href="ending.page.path">{{ ending.page.title ? `Continue to ${ending.page.title}` : 'Continue' }}</a>
      </p>
    </div>
    <form v-else class="contact-form" method="post" :action="submitPath(form.key)" :enctype="takesFiles ? 'multipart/form-data' : undefined" novalidate :aria-labelledby="heading ? headingId : undefined" :aria-label="heading ? undefined : form.name" @submit.prevent="onSubmit">
      <template v-if="multi">
        <p class="form-progress" tabindex="-1">Step {{ pos.index }} of {{ pos.total }}</p>
        <progress :value="pos.index" :max="pos.total" aria-hidden="true" />
      </template>
      <h3 v-if="multi && step?.title" class="form-step-title" tabindex="-1">{{ step.title }}</h3>
      <p v-if="multi && step?.description">{{ step.description }}</p>
      <p v-if="message" class="form-message" role="alert" tabindex="-1">{{ message }}</p>
      <div class="form-grid">
        <FormField
          v-for="field in fields"
          :key="field.key"
          :form-key="form.key"
          :field="field"
          :value="state.answers[field.key]"
          :error="state.errors[field.key]"
          :calculated="calc[field.key]"
          :files="filesMode"
          :enhanced="mounted"
          @update="(v) => set(field.key, v)"
          @blur="() => onBlur(field.key)"
          @fail="(text) => onFileRefused(field.key, text)"
          @uploading="(busy) => onUploading(field.key, busy)"
        />
      </div>
      <div class="lw-hp" aria-hidden="true">
        <label>Leave this empty <input v-model="website" name="website" tabindex="-1" autocomplete="off" /></label>
      </div>
      <input type="hidden" :name="STATE_FIELD" :value="nativeStateValue(form, state)" />
      <input v-if="takesFiles && form.native?.files" type="hidden" :name="FILES_FIELD" :value="form.native.files" />
      <input type="hidden" :name="RETURN_FIELD" :value="form.native?.returnTo ?? `/forms/${form.key}`" />
      <div v-if="last && useTurnstile" ref="turnstileEl" class="turnstile" aria-live="polite" />
      <p class="form-actions">
        <button v-if="mounted && state.history.length" type="button" class="button button-secondary" @click="goBack">Back</button>
        <button type="submit" class="button" :disabled="sending" :aria-busy="sending ? 'true' : undefined" :aria-disabled="uploading.length ? 'true' : undefined">
          {{ !last ? 'Next' : sending ? 'Sending…' : 'Send' }}
        </button>
      </p>
    </form>
  </div>
</template>
