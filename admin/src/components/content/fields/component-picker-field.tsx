'use client';

import { useState } from 'react';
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

interface ComponentItem {
  id: string;
  type: string;
  fields: Record<string, unknown>;
}

interface SortableItemProps {
  item: ComponentItem;
  index: number;
  componentSchema: { fields: FieldDefinition[] } | undefined;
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
          <span className="font-medium flex-1">{item.type}</span>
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

export function ComponentPickerField({
  field,
  value,
  onChange,
  error,
  disabled,
  schema,
}: ComponentFieldProps) {
  const items = (value as ComponentItem[]) || [];
  const allowedComponents = field.components || schema?.allowedComponents || [];
  const componentSchemas = schema?.components || {};

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (active.id !== over?.id) {
      const oldIndex = items.findIndex((i) => i.id === active.id);
      const newIndex = items.findIndex((i) => i.id === over?.id);
      const newItems = arrayMove(items, oldIndex, newIndex);
      onChange(newItems);
    }
  }

  function handleAdd(componentType: string) {
    const newItem: ComponentItem = {
      id: generateId(),
      type: componentType,
      fields: {},
    };
    onChange([...items, newItem]);
  }

  function handleUpdate(index: number, fields: Record<string, unknown>) {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], fields };
    onChange(newItems);
  }

  function handleRemove(index: number) {
    const newItems = items.filter((_, i) => i !== index);
    onChange(newItems);
  }

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-500 ml-1">*</span>}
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
                {componentType}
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
