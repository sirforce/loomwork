'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import type { ComponentFieldProps } from './types';
import type { FieldDefinition } from '@/lib/cms-api';
import { renderField } from './index';

interface ComponentValue {
  [key: string]: unknown;
}

export function ComponentField({
  field,
  value,
  onChange,
  error,
  disabled,
  schema,
}: ComponentFieldProps) {
  const componentValue = (value as ComponentValue) || {};
  // The schema names the component (field.component), as the API reads it; inline fields also work
  const componentFields =
    (field.component ? schema?.components?.[field.component]?.fields : undefined) ??
    field.fields ??
    schema?.components?.[field.key]?.fields ??
    [];

  function handleFieldChange(fieldKey: string, fieldValue: unknown) {
    onChange({
      ...componentValue,
      [fieldKey]: fieldValue,
    });
  }

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">{field.name}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {componentFields.map((componentField: FieldDefinition) => (
            <div key={componentField.key}>
              {renderField(
                componentField,
                componentValue[componentField.key],
                (v) => handleFieldChange(componentField.key, v),
                undefined,
                disabled,
                schema
              )}
            </div>
          ))}
          {componentFields.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No fields defined for this component
            </p>
          )}
        </CardContent>
      </Card>

      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
