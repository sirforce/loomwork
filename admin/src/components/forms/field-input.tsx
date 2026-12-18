'use client';

/**
 * A respondent-facing control for one field, as sites render it: native,
 * labelled controls with help and error text linked by aria-describedby.
 * Used by the builder's live preview and the pipeline test run.
 */
import { ADDRESS_PARTS, type Field } from '@loomwork-cms/forms';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { controlClass } from './ui';

const NAME_PARTS: Array<[string, string]> = [
  ['prefix', 'Prefix'],
  ['first', 'First name'],
  ['middle', 'Middle name'],
  ['last', 'Last name'],
  ['suffix', 'Suffix'],
];
const ADDRESS_LABELS: Record<string, string> = {
  line1: 'Street address',
  line2: 'Address line 2',
  city: 'City',
  region: 'State / region',
  postal_code: 'Postal code',
  country: 'Country',
};

interface Props {
  field: Field;
  value: unknown;
  onChange: (v: unknown) => void;
  error?: string | undefined;
  idPrefix: string;
  /** Calculated value to show for calculation fields. */
  computed?: unknown;
}

export function FieldInput({ field: f, value, onChange, error, idPrefix, computed }: Props) {
  const id = `${idPrefix}-${f.key}`;
  const helpId = f.help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;
  const aria = { 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined, 'aria-required': f.required || undefined } as const;
  const label = (
    <span className="text-sm font-medium">
      {f.label || f.key}
      {f.required && <span className="ml-0.5 text-destructive" aria-hidden>*</span>}
    </span>
  );
  const help = f.help ? (
    <p id={helpId} className="text-xs text-muted-foreground">
      {f.help}
    </p>
  ) : null;
  const err = error ? (
    <p id={errorId} className="text-xs font-medium text-destructive">
      {error}
    </p>
  ) : null;

  if (f.type === 'heading') return <h3 className="font-display text-lg font-semibold">{f.label}</h3>;
  if (f.type === 'section') {
    return (
      <div className="border-b pb-2">
        <h3 className="font-display text-base font-semibold">{f.label}</h3>
        {f.text && <p className="text-sm text-muted-foreground">{f.text}</p>}
      </div>
    );
  }
  if (f.type === 'statement') {
    return (
      <div className="space-y-1">
        {f.label && <p className="font-medium">{f.label}</p>}
        {f.text && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{f.text}</p>}
      </div>
    );
  }
  if (f.type === 'hidden') return null;

  const str = value === undefined || value === null ? '' : String(value);
  const text = (type: string, extra: Record<string, unknown> = {}) => (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block">
        {label}
      </label>
      <input id={id} type={type} className={cn(controlClass, 'h-11')} placeholder={f.placeholder} value={str} onChange={(e) => onChange(e.target.value)} {...aria} {...extra} />
      {help}
      {err}
    </div>
  );

  switch (f.type) {
    case 'short_text':
      return text('text', { maxLength: f.validation?.max_length });
    case 'email':
      return text('email', { inputMode: 'email', autoComplete: 'email' });
    case 'phone':
      return text('tel', { inputMode: 'tel', autoComplete: 'tel' });
    case 'url':
      return text('url', { inputMode: 'url' });
    case 'number':
      return text('number', { inputMode: 'decimal', min: f.validation?.min, max: f.validation?.max });
    case 'date':
      return text('date');
    case 'time':
      return text('time');
    case 'long_text':
      return (
        <div className="space-y-1.5">
          <label htmlFor={id} className="block">
            {label}
          </label>
          <textarea id={id} className={cn(controlClass, 'min-h-[100px]')} placeholder={f.placeholder} value={str} onChange={(e) => onChange(e.target.value)} {...aria} />
          {help}
          {err}
        </div>
      );
    case 'calculation':
      return (
        <div className="space-y-1.5">
          <span className="block">{label}</span>
          <output id={id} className="block rounded-md border bg-muted px-3 py-2 text-sm tabular-nums" aria-live="polite">
            {computed === undefined || computed === null ? '—' : String(computed)}
          </output>
          {help}
        </div>
      );
    case 'dropdown':
      return (
        <div className="space-y-1.5">
          <label htmlFor={id} className="block">
            {label}
          </label>
          <select id={id} className={cn(controlClass, 'h-11')} value={str} onChange={(e) => onChange(e.target.value || undefined)} {...aria}>
            <option value="">{f.placeholder || 'Choose…'}</option>
            {(f.options ?? []).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {help}
          {err}
        </div>
      );
    case 'single_choice':
    case 'multi_choice':
    case 'yes_no': {
      const multi = f.type === 'multi_choice';
      const options = f.type === 'yes_no' ? [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] : f.options ?? [];
      const chosen = multi ? (Array.isArray(value) ? value.map(String) : []) : value === undefined ? [] : [String(value)];
      return (
        <fieldset className="space-y-2" {...aria}>
          <legend className="mb-1.5">{label}</legend>
          {help}
          <div className={cn('grid gap-2', f.type === 'yes_no' && 'grid-cols-2')}>
            {options.map((o) => {
              const checked = chosen.includes(o.value);
              return (
                <label
                  key={o.value}
                  className={cn(
                    'flex min-h-[44px] cursor-pointer items-center gap-3 rounded-md border px-3 text-sm transition-colors hover:bg-accent',
                    checked && 'border-primary bg-accent'
                  )}
                >
                  <input
                    type={multi ? 'checkbox' : 'radio'}
                    name={id}
                    className="h-4 w-4 accent-primary"
                    checked={checked}
                    onChange={(e) => {
                      if (multi) onChange(e.target.checked ? [...chosen, o.value] : chosen.filter((v) => v !== o.value));
                      else onChange(f.type === 'yes_no' ? o.value === 'true' : o.value);
                    }}
                  />
                  {o.label}
                </label>
              );
            })}
          </div>
          {err}
        </fieldset>
      );
    }
    case 'rating': {
      const max = f.max ?? 5;
      const n = Number(value) || 0;
      return (
        <fieldset className="space-y-1.5" {...aria}>
          <legend className="mb-1.5">{label}</legend>
          {help}
          <div className="flex gap-1" role="radiogroup" aria-label={f.label || f.key}>
            {Array.from({ length: max }, (_, i) => i + 1).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={n === v}
                aria-label={`${v} of ${max}`}
                className="flex h-11 w-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onChange(v)}
              >
                <Star className={cn('h-6 w-6', v <= n ? 'fill-brand-saffron text-brand-saffron' : 'text-muted-foreground')} />
              </button>
            ))}
          </div>
          {err}
        </fieldset>
      );
    }
    case 'nps':
    case 'scale': {
      const lo = f.type === 'nps' ? 0 : f.min ?? 1;
      const hi = f.type === 'nps' ? 10 : f.max ?? 10;
      const n = value === undefined || value === '' ? null : Number(value);
      return (
        <fieldset className="space-y-1.5" {...aria}>
          <legend className="mb-1.5">{label}</legend>
          {help}
          <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={f.label || f.key}>
            {Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={n === v}
                className={cn(
                  'h-11 min-w-[44px] flex-1 rounded-md border text-sm font-medium tabular-nums transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  n === v && 'border-primary bg-primary text-primary-foreground hover:bg-primary'
                )}
                onClick={() => onChange(v)}
              >
                {v}
              </button>
            ))}
          </div>
          {(f.labels?.min || f.labels?.max) && (
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>{f.labels?.min}</span>
              <span>{f.labels?.max}</span>
            </div>
          )}
          {err}
        </fieldset>
      );
    }
    case 'consent':
      return (
        <div className="space-y-1.5">
          <label className="flex min-h-[44px] cursor-pointer items-start gap-3 text-sm">
            <input id={id} type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={value === true} onChange={(e) => onChange(e.target.checked)} {...aria} />
            {label}
          </label>
          {help}
          {err}
        </div>
      );
    case 'name':
    case 'address': {
      const parts = f.type === 'name' ? NAME_PARTS.filter(([k]) => (f.parts ?? ['first', 'last']).includes(k)) : (f.parts ?? ADDRESS_PARTS).map((k) => [k, ADDRESS_LABELS[k] ?? k] as [string, string]);
      const obj = (value && typeof value === 'object' ? value : {}) as Record<string, string>;
      return (
        <fieldset className="space-y-1.5" {...aria}>
          <legend className="mb-1.5">{label}</legend>
          {help}
          <div className="grid gap-2 sm:grid-cols-2">
            {parts.map(([k, l]) => (
              <label key={k} className={cn('space-y-1 text-xs text-muted-foreground', k === 'line1' || k === 'line2' ? 'sm:col-span-2' : '')}>
                {l}
                <input
                  type="text"
                  className={cn(controlClass, 'h-11 text-foreground')}
                  value={obj[k] ?? ''}
                  autoComplete={f.type === 'name' ? (k === 'first' ? 'given-name' : k === 'last' ? 'family-name' : undefined) : k === 'line1' ? 'address-line1' : k === 'postal_code' ? 'postal-code' : undefined}
                  onChange={(e) => onChange({ ...obj, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {err}
        </fieldset>
      );
    }
    case 'file':
      return (
        <div className="space-y-1.5">
          <label htmlFor={id} className="block">
            {label}
          </label>
          <input
            id={id}
            type="file"
            accept={(f.accept ?? []).join(',') || undefined}
            className={cn(controlClass, 'h-11 py-2 file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-medium')}
            onChange={(e) => onChange(e.target.files?.[0]?.name)}
            {...aria}
          />
          {help}
          {err}
        </div>
      );
    default:
      return text('text');
  }
}
