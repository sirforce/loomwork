'use client';

import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { FieldProps } from './types';

export function NumberField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>
      <Input
        type="number"
        inputMode="numeric"
        value={value !== undefined && value !== null ? String(value) : ''}
        onChange={(e) => {
          const val = e.target.value;
          if (val === '') {
            onChange(null);
          } else {
            const num = parseFloat(val);
            onChange(isNaN(num) ? null : num);
          }
        }}
        placeholder={field.placeholder}
        disabled={disabled}
      />
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
