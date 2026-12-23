'use client';

import { useId } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { FieldProps } from './types';

export function ShortTextField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  // The label names its input, for screen readers and for a click on the label
  const id = useId();
  // A list of short texts (multiple: true), such as the alt texts of a gallery
  const multiple = field.multiple === true || Array.isArray(value);
  const values = Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v : String(v ?? ''))) : [];

  return (
    <div className="space-y-2">
      <Label {...(!multiple && { htmlFor: id })}>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>
      {multiple ? (
        <div className="space-y-2">
          {values.map((v, i) => (
            <div key={i} className="flex gap-2">
              <Input
                aria-label={`${field.name} ${i + 1}`}
                value={v}
                onChange={(e) => onChange(values.map((x, j) => (j === i ? e.target.value : x)))}
                placeholder={field.placeholder}
                maxLength={field.maxLength}
                disabled={disabled}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0"
                aria-label={`Remove ${field.name} ${i + 1}`}
                onClick={() => onChange(values.filter((_, j) => j !== i))}
                disabled={disabled}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...values, ''])} disabled={disabled}>
            <Plus className="mr-2 h-4 w-4" />
            Add
          </Button>
        </div>
      ) : (
        <Input
          id={id}
          value={(value as string) || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder}
          maxLength={field.maxLength}
          disabled={disabled}
        />
      )}
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
