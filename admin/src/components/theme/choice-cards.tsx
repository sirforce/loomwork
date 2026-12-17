'use client';

import { cn } from '@/lib/utils';

export interface Choice<T extends string> {
  value: T;
  label: string;
  hint?: string;
  thumb?: React.ReactNode;
}

interface ChoiceCardsProps<T extends string> {
  name: string;
  label: string;
  description?: string;
  value: T;
  choices: readonly Choice<T>[];
  onChange: (value: T) => void;
  disabled?: boolean;
  error?: string;
  columns?: 2 | 3 | 4;
}

/** A radio group drawn as cards with a small picture of each choice. */
export function ChoiceCards<T extends string>({ name, label, description, value, choices, onChange, disabled, error, columns = 4 }: ChoiceCardsProps<T>) {
  const id = `theme-${name}`;
  return (
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-sm font-medium">{label}</legend>
      {description && <p className="text-xs text-muted-foreground">{description}</p>}
      <div
        role="radiogroup"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn('grid grid-cols-2 gap-2', columns === 3 && 'sm:grid-cols-3', columns === 4 && 'sm:grid-cols-4')}
      >
        {choices.map((choice) => {
          const checked = choice.value === value;
          return (
            <label
              key={choice.value}
              className={cn(
                'group relative flex min-h-[44px] cursor-pointer flex-col gap-2 rounded-lg border bg-background p-2 text-left transition-colors',
                'hover:border-primary/60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2',
                checked ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border',
                disabled && 'cursor-default opacity-70 hover:border-border'
              )}
            >
              <input
                type="radio"
                className="sr-only"
                name={id}
                value={choice.value}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(choice.value)}
              />
              {choice.thumb && (
                <span aria-hidden className="block h-14 overflow-hidden rounded-md border bg-muted/40 text-muted-foreground">
                  {choice.thumb}
                </span>
              )}
              <span className="text-sm font-medium leading-tight">{choice.label}</span>
              {choice.hint && <span className="text-xs leading-snug text-muted-foreground">{choice.hint}</span>}
            </label>
          );
        })}
      </div>
      {error && (
        <p id={`${id}-error`} className="text-xs text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
