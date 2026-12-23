<script setup lang="ts">
/** One form field as an accessible native control (shared/loomwork/forms.ts decides which). */
import { computed } from 'vue';
import {
  PART_LABELS,
  autocompleteFor,
  choiceValue,
  choicesFor,
  controlFor,
  describedBy,
  fieldIds,
  fileNote,
  fromChoice,
  inputType,
  partsFor,
  type Field,
} from '../../shared/loomwork/forms';

const props = defineProps<{ formKey: string; field: Field; value: unknown; error?: string; calculated?: number; demoFiles?: boolean }>();
const emit = defineEmits<{ update: [value: unknown]; blur: [] }>();

const f = computed(() => props.field);
const control = computed(() => controlFor(f.value));
const ids = computed(() => fieldIds(props.formKey, f.value));
const described = computed(() => describedBy(props.formKey, f.value, props.error));
const choices = computed(() => choicesFor(f.value));
const parts = computed(() => (props.value && typeof props.value === 'object' && !Array.isArray(props.value) ? (props.value as Record<string, string>) : {}));
const list = computed(() => (Array.isArray(props.value) ? (props.value as string[]) : []));
const label = computed(() => f.value.label ?? f.value.key);
const text = (e: Event) => (e.target as HTMLInputElement).value;

function toggle(value: string, on: boolean) {
  emit('update', on ? [...list.value.filter((v) => v !== value), value] : list.value.filter((v) => v !== value));
}
function setPart(part: string, v: string) {
  emit('update', { ...parts.value, [part]: v });
}
/** When focus leaves the whole field (not just moves between its controls), ask the form to validate this key. */
function onFocusOut(e: FocusEvent) {
  const root = e.currentTarget as HTMLElement;
  if (e.relatedTarget instanceof Node && root.contains(e.relatedTarget)) return;
  emit('blur');
}
</script>

<template>
  <div class="form-field" :class="[`field-${f.type}`, f.width && `width-${f.width}`, error && 'has-error']" :data-field="f.key" @focusout="onFocusOut">
    <template v-if="control === 'heading'">
      <h3 class="form-heading">{{ f.label ?? f.text }}</h3>
      <p v-if="f.label && f.text" class="muted">{{ f.text }}</p>
    </template>
    <p v-else-if="control === 'statement'" class="form-statement">{{ f.text ?? f.label }}</p>

    <template v-else-if="control === 'input' || control === 'textarea' || control === 'select' || control === 'output' || control === 'file'">
      <label :for="ids.id" class="form-label">
        {{ label }}<span v-if="f.required" class="required" aria-hidden="true">&nbsp;*</span>
      </label>
      <p v-if="f.help" :id="ids.help" class="form-help">{{ f.help }}</p>
      <textarea
        v-if="control === 'textarea'"
        :id="ids.id"
        :name="f.key"
        rows="5"
        :value="choiceValue(value)"
        :placeholder="f.placeholder"
        :required="f.required"
        :maxlength="f.validation?.max_length"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="described"
        @input="emit('update', text($event))"
      />
      <select
        v-else-if="control === 'select'"
        :id="ids.id"
        :name="f.key"
        :required="f.required"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="described"
        @change="emit('update', text($event) || undefined)"
      >
        <option value="" :selected="!value">{{ f.placeholder ?? 'Choose…' }}</option>
        <option v-for="c in choices" :key="c.value" :value="c.value" :selected="choiceValue(value) === c.value">{{ c.label }}</option>
      </select>
      <output v-else-if="control === 'output'" :id="ids.id" class="form-output" :aria-describedby="described">{{ calculated ?? '–' }}</output>
      <!--
        Demonstration (LOOMWORK_DEMO_FILES=true): a real picker whose file stays in the browser. No name, so a form
        post never carries it; no handler, so the script never reads it. Nothing is sent for the field.
      -->
      <template v-else-if="control === 'file' && demoFiles">
        <input :id="ids.id" type="file" :accept="f.accept?.join(',')" :aria-describedby="`${ids.id}-note`" />
        <p :id="`${ids.id}-note`" :class="error ? 'form-error' : 'form-help'">{{ error ?? fileNote(f, true) }}</p>
      </template>
      <!-- No control: the note says why. When Send is refused for a required file field, the note becomes the error. -->
      <p v-else-if="control === 'file'" :id="ids.id" :class="error ? 'form-error' : 'form-help'">{{ error ?? fileNote(f) }}</p>
      <input
        v-else
        :id="ids.id"
        :name="f.key"
        :type="inputType(f)"
        :value="choiceValue(value)"
        :placeholder="f.placeholder"
        :required="f.required"
        :autocomplete="autocompleteFor(f)"
        :inputmode="f.type === 'number' ? 'decimal' : undefined"
        :min="f.validation?.min"
        :max="f.validation?.max"
        :maxlength="f.validation?.max_length"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="described"
        @input="emit('update', text($event))"
      />
    </template>

    <div v-else-if="control === 'checkbox'" class="form-check">
      <input
        :id="ids.id"
        type="checkbox"
        :name="f.key"
        :checked="value === true"
        :required="f.required"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="described"
        @change="emit('update', ($event.target as HTMLInputElement).checked)"
      />
      <label :for="ids.id">{{ label }}<span v-if="f.required" class="required" aria-hidden="true">&nbsp;*</span></label>
      <p v-if="f.help" :id="ids.help" class="form-help">{{ f.help }}</p>
    </div>

    <fieldset v-else :id="ids.id" class="form-group" :class="`group-${control}`" :aria-describedby="described" tabindex="-1">
      <legend class="form-label">{{ label }}<span v-if="f.required" class="required" aria-hidden="true">&nbsp;*</span></legend>
      <p v-if="f.help" :id="ids.help" class="form-help">{{ f.help }}</p>
      <template v-if="control === 'radios'">
        <p v-if="f.labels?.min || f.labels?.max" class="scale-labels muted">
          <span>{{ f.labels?.min }}</span><span>{{ f.labels?.max }}</span>
        </p>
        <div class="choices" :class="{ scale: ['rating', 'nps', 'scale'].includes(f.type) }">
          <label v-for="c in choices" :key="c.value" class="choice">
            <input
              type="radio"
              :name="`${formKey}-${f.key}`"
              :value="c.value"
              :checked="choiceValue(value) === c.value"
              :required="f.required"
              @change="emit('update', fromChoice(f, c.value))"
            />
            <span>{{ c.label }}</span>
          </label>
        </div>
      </template>
      <div v-else-if="control === 'checkboxes'" class="choices">
        <label v-for="c in choices" :key="c.value" class="choice">
          <input
            type="checkbox"
            :name="`${formKey}-${f.key}`"
            :value="c.value"
            :checked="list.includes(c.value)"
            :aria-invalid="error ? 'true' : undefined"
            @change="toggle(c.value, ($event.target as HTMLInputElement).checked)"
          />
          <span>{{ c.label }}</span>
        </label>
      </div>
      <div v-else-if="control === 'parts'" class="parts">
        <label v-for="part in partsFor(f)" :key="part" class="part">
          <span>{{ PART_LABELS[part] ?? part }}</span>
          <input
            :name="`${f.key}.${part}`"
            :value="parts[part] ?? ''"
            :autocomplete="autocompleteFor(f, part)"
            :aria-invalid="error ? 'true' : undefined"
            @input="setPart(part, text($event))"
          />
        </label>
      </div>
    </fieldset>

    <p v-if="error && control !== 'file'" :id="ids.error" class="form-error">{{ error }}</p>
  </div>
</template>
