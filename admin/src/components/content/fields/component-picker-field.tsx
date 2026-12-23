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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ComponentFieldProps } from './types';
import type { FieldDefinition } from '@/lib/cms-api';
import { renderField } from './index';

/** A section as stored: { type, fields } (the shape the API, packages and starters use). */
interface Section {
  type: string;
  fields: Record<string, unknown>;
}

interface ComponentItem extends Section {
  /** In-memory id for drag-and-drop and React keys; never saved */
  id: string;
}

interface SortableItemProps {
  item: ComponentItem;
  index: number;
  componentSchema: { name?: string; fields: FieldDefinition[] } | undefined;
  onUpdate: (fields: Record<string, unknown>) => void;
  onRemove: () => void;
  disabled?: boolean;
  schema?: ComponentFieldProps['schema'];
}

function SortableComponentItem({
  item,
  componentSchema,
  onUpdate,
  onRemove,
  disabled,
  schema,
}: SortableItemProps) {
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

  const fields = componentSchema?.fields || [];
  const label = componentSchema?.name || item.type;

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
          <span className="font-medium flex-1">{label}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsExpanded(!isExpanded)}
            aria-label={isExpanded ? `Collapse ${label}` : `Expand ${label}`}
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
            aria-label={`Remove ${label}`}
          >
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </CardHeader>
      {isExpanded && (
        <CardContent className="pt-0 space-y-4">
          {fields.map((fieldDef) => (
            <div key={fieldDef.key}>
              {renderField(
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
          {fields.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No fields defined for this component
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

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Sections are stored as { type, fields }. Also read the single-key shape
 * ({ rich_text: { … } }) and older { id, type, fields } rows; edits save { type, fields }.
 */
export function toSection(entry: unknown): Section {
  if (!isObject(entry)) return { type: 'unknown', fields: {} };
  if (typeof entry.type === 'string') return { type: entry.type, fields: isObject(entry.fields) ? entry.fields : {} };
  const keys = Object.keys(entry);
  if (keys.length === 1 && isObject(entry[keys[0]!])) return { type: keys[0]!, fields: entry[keys[0]!] as Record<string, unknown> };
  return { type: 'unknown', fields: {} };
}

export function ComponentPickerField({
  field,
  value,
  onChange,
  error,
  disabled,
  schema,
}: ComponentFieldProps) {
  const sections = (Array.isArray(value) ? value : []).map(toSection);
  const allowedComponents = field.components || schema?.allowedComponents || [];
  const componentSchemas = schema?.components || {};

  // Stable ids for drag-and-drop and React keys; kept in memory, never saved
  const ids = useRef<string[]>([]);
  while (ids.current.length < sections.length) ids.current.push(generateId());
  if (ids.current.length > sections.length) ids.current = ids.current.slice(0, sections.length);
  const items: ComponentItem[] = sections.map((s, i) => ({ ...s, id: ids.current[i]! }));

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
    onChange(arrayMove(sections, oldIndex, newIndex));
  }

  function handleAdd(componentType: string) {
    ids.current = [...ids.current, generateId()];
    onChange([...sections, { type: componentType, fields: {} }]);
  }

  function handleUpdate(index: number, fields: Record<string, unknown>) {
    onChange(sections.map((s, i) => (i === index ? { ...s, fields } : s)));
  }

  function handleRemove(index: number) {
    ids.current = ids.current.filter((_, i) => i !== index);
    onChange(sections.filter((_, i) => i !== index));
  }

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={items.map((i) => i.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-3">
            {items.map((item, index) => (
              <SortableComponentItem
                key={item.id}
                item={item}
                index={index}
                componentSchema={componentSchemas[item.type]}
                onUpdate={(fields) => handleUpdate(index, fields)}
                onRemove={() => handleRemove(index)}
                disabled={disabled}
                schema={schema}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>

      {allowedComponents.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="w-full" disabled={disabled}>
              <Plus className="mr-2 h-4 w-4" />
              Add Component
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-full">
            {allowedComponents.map((componentType) => (
              <DropdownMenuItem
                key={componentType}
                onClick={() => handleAdd(componentType)}
              >
                {componentSchemas[componentType]?.name || componentType}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}
    </div>
  );
}
