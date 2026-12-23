'use client';

import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { FieldProps } from './types';

export function DropdownField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  const options = dropdownOptions(field.options);

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>
      <Select
        value={(value as string) || ''}
        onValueChange={onChange}
        disabled={disabled}
      >
        <SelectTrigger>
          <SelectValue placeholder={field.placeholder || 'Select an option'} />
        </SelectTrigger>
        <SelectContent>
          {/* The select can't hold an empty value: without one, nothing is chosen */}
          {options.filter((option) => option.value !== '').map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}

/** Dropdown options may be stored as plain strings or as { label, value } pairs. */
export function dropdownOptions(
  options: Array<{ label: string; value: string } | string> | undefined
): Array<{ label: string; value: string }> {
  return (options ?? []).map((o) => (typeof o === 'string' ? { label: o, value: o } : o));
}
