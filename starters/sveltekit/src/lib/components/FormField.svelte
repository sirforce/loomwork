<script lang="ts">
  /** One form field as an accessible native control (#lib/loomwork/forms decides which). */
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
  } from '#lib/loomwork/forms';

  let {
    formKey,
    field: f,
    value,
    error,
    calculated,
    demoFiles = false,
    onupdate,
    onblur,
  }: {
    formKey: string;
    field: Field;
    value: unknown;
    error?: string;
    calculated?: number;
    demoFiles?: boolean;
    onupdate: (v: unknown) => void;
    onblur?: () => void;
  } = $props();

  const control = $derived(controlFor(f));
  const ids = $derived(fieldIds(formKey, f));
  const described = $derived(describedBy(formKey, f, error));
  const choices = $derived(choicesFor(f));
  const parts = $derived(value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, string>) : {});
  const list = $derived(Array.isArray(value) ? (value as string[]) : []);
  const label = $derived(f.label ?? f.key);
  const invalid = $derived(error ? ('true' as const) : undefined);
  const text = (e: Event) => (e.currentTarget as HTMLInputElement).value;
  const toggle = (v: string, on: boolean) => onupdate(on ? [...list.filter((x) => x !== v), v] : list.filter((x) => x !== v));
  /** When focus leaves the whole field, ask the form to validate this key. */
  function onFocusOut(e: FocusEvent) {
    const root = e.currentTarget as HTMLElement;
    if (e.relatedTarget instanceof Node && root.contains(e.relatedTarget)) return;
    onblur?.();
  }
</script>

{#snippet req()}{#if f.required}<span class="required" aria-hidden="true">&nbsp;*</span>{/if}{/snippet}

<div class="form-field field-{f.type} {f.width ? `width-${f.width}` : ''}" class:has-error={error} data-field={f.key} onfocusout={onFocusOut}>
  {#if control === 'heading'}
    <h3 class="form-heading">{f.label ?? f.text}</h3>
    {#if f.label && f.text}<p class="muted">{f.text}</p>{/if}
  {:else if control === 'statement'}
    <p class="form-statement">{f.text ?? f.label}</p>
  {:else if control === 'input' || control === 'textarea' || control === 'select' || control === 'output' || control === 'file'}
    <label for={ids.id} class="form-label">{label}{@render req()}</label>
    {#if f.help}<p id={ids.help} class="form-help">{f.help}</p>{/if}
    {#if control === 'textarea'}
      <textarea
        id={ids.id}
        name={f.key}
        rows="5"
        value={choiceValue(value)}
        placeholder={f.placeholder}
        required={f.required}
        maxlength={f.validation?.max_length}
        aria-invalid={invalid}
        aria-describedby={described}
        oninput={(e) => onupdate(text(e))}
      ></textarea>
    {:else if control === 'select'}
      <select
        id={ids.id}
        name={f.key}
        required={f.required}
        aria-invalid={invalid}
        aria-describedby={described}
        onchange={(e) => onupdate(text(e) || undefined)}
      >
        <option value="" selected={!value}>{f.placeholder ?? 'Choose…'}</option>
        {#each choices as c, i (i)}<option value={c.value} selected={choiceValue(value) === c.value}>{c.label}</option>{/each}
      </select>
    {:else if control === 'output'}
      <output id={ids.id} class="form-output" aria-describedby={described}>{calculated ?? '–'}</output>
    {:else if control === 'file' && demoFiles}
      <!--
        Demonstration (LOOMWORK_DEMO_FILES=true): a real picker whose file stays in the browser. No name, so a form
        post never carries it; no handler, so the script never reads it. Nothing is sent for the field.
      -->
      <input id={ids.id} type="file" accept={f.accept?.join(',')} aria-describedby="{ids.id}-note" />
      <p id="{ids.id}-note" class={error ? 'form-error' : 'form-help'}>{error ?? fileNote(f, true)}</p>
    {:else if control === 'file'}
      <!-- No control: the note says why. When Send is refused for a required file field, the note becomes the error. -->
      <p id={ids.id} class={error ? 'form-error' : 'form-help'}>{error ?? fileNote(f)}</p>
    {:else}
      <input
        id={ids.id}
        name={f.key}
        type={inputType(f)}
        value={choiceValue(value)}
        placeholder={f.placeholder}
        required={f.required}
        autocomplete={autocompleteFor(f) as never}
        inputmode={f.type === 'number' ? 'decimal' : undefined}
        min={f.validation?.min}
        max={f.validation?.max}
        maxlength={f.validation?.max_length}
        aria-invalid={invalid}
        aria-describedby={described}
        oninput={(e) => onupdate(text(e))}
      />
    {/if}
  {:else if control === 'checkbox'}
    <div class="form-check">
      <input
        id={ids.id}
        type="checkbox"
        name={f.key}
        checked={value === true}
        required={f.required}
        aria-invalid={invalid}
        aria-describedby={described}
        onchange={(e) => onupdate(e.currentTarget.checked)}
      />
      <label for={ids.id}>{label}{@render req()}</label>
      {#if f.help}<p id={ids.help} class="form-help">{f.help}</p>{/if}
    </div>
  {:else}
    <fieldset id={ids.id} class="form-group group-{control}" aria-describedby={described} tabindex="-1">
      <legend class="form-label">{label}{@render req()}</legend>
      {#if f.help}<p id={ids.help} class="form-help">{f.help}</p>{/if}
      {#if control === 'radios'}
        {#if f.labels?.min || f.labels?.max}<p class="scale-labels muted"><span>{f.labels?.min}</span><span>{f.labels?.max}</span></p>{/if}
        <div class="choices" class:scale={['rating', 'nps', 'scale'].includes(f.type)}>
          {#each choices as c, i (i)}
            <label class="choice">
              <input
                type="radio"
                name="{formKey}-{f.key}"
                value={c.value}
                checked={choiceValue(value) === c.value}
                required={f.required}
                onchange={() => onupdate(fromChoice(f, c.value))}
              />
              <span>{c.label}</span>
            </label>
          {/each}
        </div>
      {:else if control === 'checkboxes'}
        <div class="choices">
          {#each choices as c, i (i)}
            <label class="choice">
              <input
                type="checkbox"
                name="{formKey}-{f.key}"
                value={c.value}
                checked={list.includes(c.value)}
                aria-invalid={invalid}
                onchange={(e) => toggle(c.value, e.currentTarget.checked)}
              />
              <span>{c.label}</span>
            </label>
          {/each}
        </div>
      {:else if control === 'parts'}
        <div class="parts">
          {#each partsFor(f) as part, i (i)}
            <label class="part">
              <span>{PART_LABELS[part] ?? part}</span>
              <input
                name="{f.key}.{part}"
                value={parts[part] ?? ''}
                autocomplete={autocompleteFor(f, part) as never}
                aria-invalid={invalid}
                oninput={(e) => onupdate({ ...parts, [part]: text(e) })}
              />
            </label>
          {/each}
        </div>
      {/if}
    </fieldset>
  {/if}
  {#if error && control !== 'file'}<p id={ids.error} class="form-error">{error}</p>{/if}
</div>
