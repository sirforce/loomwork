'use client';

import { useMemo, useState } from 'react';
import { renderField } from '@/components/content/fields';
import { namedFields, type FieldDefinition } from '@/lib/cms-api';
import type { ModelThing } from '@/lib/content-model/client';
import type { FieldDef } from '@/lib/content-model/draft';

/** The form as an editor will see it, with the changes that are not saved yet. What is typed goes nowhere. */
export function FormPreview({ thing, fields, library }: { thing: ModelThing; fields: FieldDef[]; library: ModelThing[] }) {
  const [values, setValues] = useState<Record<string, unknown>>({});
  const named = useMemo(() => namedFields(fields.filter((f) => f.key) as unknown as FieldDefinition[]), [fields]);
  const components = useMemo(() => Object.fromEntries([
    ...library.map((c) => [c.key, { ...(c.name && { name: c.name }), fields: c.fields }] as const),
    // A definition of its own wins, as it does in the editor
    ...Object.entries(thing.components),
  ].map(([key, c]) => [key, { ...c, fields: namedFields((c.fields ?? []) as unknown as FieldDefinition[]) }])), [library, thing]);
  if (!named.length) return <p className="text-sm text-muted-foreground">Add a field to see the form.</p>;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">This is what editors see. You can try it: nothing you type here is saved.</p>
      <div className="space-y-6 rounded-lg border p-4 sm:p-6">
        {named.map((f) => <div key={f.key}>{renderField(f, values[f.key], (v) => setValues((all) => ({ ...all, [f.key]: v })), undefined, false, { components })}</div>)}
      </div>
    </div>
  );
}
