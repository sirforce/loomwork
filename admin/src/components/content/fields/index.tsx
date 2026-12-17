'use client';

import type { FieldDefinition, FieldType } from '@/lib/cms-api';
import type { ComponentFieldProps } from './types';

import { ShortTextField } from './short-text-field';
import { LongTextField } from './long-text-field';
import { WysiwygField } from './wysiwyg-field';
import { NumberField } from './number-field';
import { DateField } from './date-field';
import { DropdownField } from './dropdown-field';
import { BooleanField } from './boolean-field';
import { MediaField } from './media-field';
import { ReferenceField } from './reference-field';
import { ComponentField } from './component-field';
import { ComponentPickerField } from './component-picker-field';
import { RepeaterField } from './repeater-field';
import { MoneyField } from './money-field';

export { ShortTextField } from './short-text-field';
export { LongTextField } from './long-text-field';
export { WysiwygField } from './wysiwyg-field';
export { NumberField } from './number-field';
export { DateField } from './date-field';
export { DropdownField } from './dropdown-field';
export { BooleanField } from './boolean-field';
export { MediaField } from './media-field';
export { ReferenceField } from './reference-field';
export { ComponentField } from './component-field';
export { ComponentPickerField } from './component-picker-field';
export { RepeaterField } from './repeater-field';
export { MoneyField } from './money-field';

export type { FieldProps, ComponentFieldProps } from './types';

type FieldComponent = React.ComponentType<ComponentFieldProps>;

export const fieldRenderers: Record<FieldType, FieldComponent> = {
  short_text: ShortTextField as FieldComponent,
  long_text: LongTextField as FieldComponent,
  wysiwyg: WysiwygField as FieldComponent,
  number: NumberField as FieldComponent,
  date: DateField as FieldComponent,
  dropdown: DropdownField as FieldComponent,
  boolean: BooleanField as FieldComponent,
  media: MediaField as FieldComponent,
  reference: ReferenceField as FieldComponent,
  component: ComponentField,
  component_picker: ComponentPickerField,
  repeater: RepeaterField,
};

export function renderField(
  field: FieldDefinition,
  value: unknown,
  onChange: (value: unknown) => void,
  error?: string,
  disabled?: boolean,
  schema?: ComponentFieldProps['schema']
): React.ReactNode {
  // Money in minor units (spec 057): a currency input instead of a plain number
  if (field.type === 'number' && field.format === 'money') {
    return <MoneyField field={field} value={value} onChange={onChange} error={error} disabled={disabled} currency={field.currency} />;
  }

  const FieldComponent = fieldRenderers[field.type];

  if (!FieldComponent) {
    return (
      <div className="p-4 border border-dashed rounded-lg text-muted-foreground">
        Unknown field type: {field.type}
      </div>
    );
  }

  return (
    <FieldComponent
      field={field}
      value={value}
      onChange={onChange}
      error={error}
      disabled={disabled}
      schema={schema}
    />
  );
}
