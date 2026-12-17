'use client';

import { useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { minorToInput, parseMoneyInput } from '@/lib/commerce/money';
import type { FieldProps } from './types';

/**
 * A price in integer minor units (spec 057): the editor types "18.00" and the
 * field stores 1800. Zero-decimal currencies (JPY) store the amount as typed.
 */
export function MoneyField({ field, value, onChange, error, disabled, currency = 'USD' }: FieldProps & { currency?: string }) {
  const id = useId();
  const minor = typeof value === 'number' && Number.isFinite(value) ? value : null;
  const [text, setText] = useState(() => minorToInput(minor, currency));
  const [invalid, setInvalid] = useState(false);

  // Follow outside changes (another row reordered, currency switched) unless the text already means this value
  useEffect(() => {
    if (parseMoneyInput(text, currency) !== minor) {
      setText(minorToInput(minor, currency));
      setInvalid(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minor, currency]);

  const typed = parseMoneyInput(text, currency);
  const stored = typed === undefined ? minor : typed;
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const shown = error ?? (invalid ? 'Enter an amount like 18.00' : undefined);

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>
        {field.name}
        {field.required && <span className="ml-1 text-red-500">*</span>}
      </Label>
      <div className="flex items-stretch">
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className="rounded-r-none"
          value={text}
          placeholder={field.placeholder ?? minorToInput(0, currency)}
          disabled={disabled}
          aria-invalid={shown ? true : undefined}
          aria-describedby={[helpId, shown ? errorId : null].filter(Boolean).join(' ')}
          onChange={(e) => {
            setText(e.target.value);
            const parsed = parseMoneyInput(e.target.value, currency);
            setInvalid(parsed === undefined);
            if (parsed !== undefined) onChange(parsed);
          }}
          onBlur={() => {
            const parsed = parseMoneyInput(text, currency);
            if (parsed !== undefined) setText(minorToInput(parsed, currency));
          }}
        />
        <span className="inline-flex items-center rounded-r-md border border-l-0 border-input bg-muted px-3 text-sm text-muted-foreground">
          {currency}
        </span>
      </div>
      <p id={helpId} className="text-xs text-muted-foreground">
        {field.description ? `${field.description} · ` : ''}
        {stored === null ? 'No price set' : `Stored as ${stored} (minor units)`}
      </p>
      {shown && (
        <p id={errorId} className="text-sm text-destructive">
          {shown}
        </p>
      )}
    </div>
  );
}
