'use client';

import { useRef, useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, Trash2, ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import type { ComponentFieldProps } from './types';
import type { FieldDefinition } from '@/lib/cms-api';
import { renderField } from './index';
import { repeaterItemNoun, repeaterRowLabel } from './repeater-labels';
import { MoneyField } from './money-field';
import { isMoneyField, moneyCurrency } from '@/lib/commerce/money-fields';

interface RepeaterItem {
  id: string;
  fields: Record<string, unknown>;
}

interface SortableRepeaterItemProps {
  item: RepeaterItem;
  parent: FieldDefinition;
  index: number;
  itemFields: FieldDefinition[];
  onUpdate: (fields: Record<string, unknown>) => void;
  onRemove: () => void;
  disabled?: boolean;
  schema?: ComponentFieldProps['schema'];
}

function SortableRepeaterItem({
  item,
  parent,
  index,
  itemFields,
  onUpdate,
  onRemove,
  disabled,
  schema,
}: SortableRepeaterItemProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <Card ref={setNodeRef} style={style} className="relative">
      <CardHeader className="py-3 px-4">
        <div className="flex items-center gap-2">
          <button
            {...attributes}
            {...listeners}
            className="cursor-grab hover:bg-muted p-1 rounded"
            disabled={disabled}
          >
            <GripVertical className="h-4 w-4 text-muted-foreground" />
          </button>
          <span className="font-medium flex-1 truncate">{repeaterRowLabel(item.fields, itemFields, index, parent.name ?? '')}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsExpanded(!isExpanded)}
          >
            {isExpanded ? (
              <ChevronUp className="h-4 w-4" />
            ) : (
              <ChevronDown className="h-4 w-4" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={onRemove}
            disabled={disabled}
            aria-label="Remove item"
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </CardHeader>
      {isExpanded && (
        <CardContent className="pt-0 space-y-4">
          {itemFields.map((fieldDef) => (
            <div key={fieldDef.key}>
              {isMoneyField(fieldDef, parent) ? (
                <MoneyField
                  field={fieldDef}
                  value={item.fields[fieldDef.key]}
                  onChange={(v) => onUpdate({ ...item.fields, [fieldDef.key]: v })}
                  disabled={disabled}
                  currency={moneyCurrency(fieldDef, item.fields)}
                />
              ) : renderField(
                fieldDef,
                item.fields[fieldDef.key],
                (v) =>
                  onUpdate({
                    ...item.fields,
                    [fieldDef.key]: v,
                  }),
                undefined,
                disabled,
                schema
              )}
            </div>
          ))}
          {itemFields.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No fields defined for this repeater
            </p>
          )}
        </CardContent>
      )}
    </Card>
  );
}

function generateId(): string {
  return Math.random().toString(36).substring(2, 9);
}

/**
 * Rows are stored as plain objects ({ title: 'Fast', … }), the shape the API and
 * packages use. Older data may wrap rows as { id, fields }; both are read.
 */
function rowFields(row: unknown): Record<string, unknown> {
  if (row && typeof row === 'object' && !Array.isArray(row)) {
    const r = row as Record<string, unknown>;
    if (typeof r.id === 'string' && r.fields && typeof r.fields === 'object' && Object.keys(r).length === 2) {
      return r.fields as Record<string, unknown>;
    }
    return r;
  }
  return {};
}

export function RepeaterField({
  field,
  value,
  onChange,
  error,
  disabled,
  schema,
}: ComponentFieldProps) {
  const rows = (Array.isArray(value) ? value : []).map(rowFields);
  const itemFields: FieldDefinition[] = field.fields ?? [];

  // Stable ids for drag-and-drop and React keys; kept in memory, never saved
  const ids = useRef<string[]>([]);
  while (ids.current.length < rows.length) ids.current.push(generateId());
  if (ids.current.length > rows.length) ids.current = ids.current.slice(0, rows.length);
  const items: RepeaterItem[] = rows.map((fields, i) => ({ id: ids.current[i]!, fields }));

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = ids.current.indexOf(String(active.id));
    const newIndex = ids.current.indexOf(String(over.id));
    ids.current = arrayMove(ids.current, oldIndex, newIndex);
    onChange(arrayMove(rows, oldIndex, newIndex));
  }

  function handleAdd() {
    ids.current = [...ids.current, generateId()];
    onChange([...rows, {}]);
  }

  function handleUpdate(index: number, fields: Record<string, unknown>) {
    onChange(rows.map((row, i) => (i === index ? fields : row)));
  }

  function handleRemove(index: number) {
    ids.current = ids.current.filter((_, i) => i !== index);
    onChange(rows.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-3">
            {items.map((item, index) => (
              <SortableRepeaterItem
                key={item.id}
                item={item}
                parent={field}
                index={index}
                itemFields={itemFields}
                onUpdate={(fields) => handleUpdate(index, fields)}
                onRemove={() => handleRemove(index)}
                disabled={disabled}
                schema={schema}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      <Button variant="outline" className="w-full" onClick={handleAdd} disabled={disabled}>
        <Plus className="mr-2 h-4 w-4" />
        Add {repeaterItemNoun(field.name ?? 'Item')}
      </Button>

      {field.description && <p className="text-sm text-muted-foreground">{field.description}</p>}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
