'use client';

import { useRef, useState } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type UniqueIdentifier } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, GripVertical, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { addField, blankField, FIELD_KINDS, kindLabel, moveField, nestedIn, removeField, updateDef, updateKey, updateLabel, type Draft, type DraftField, type FieldKind, type Known } from '@/lib/content-model/draft';
import { FieldSettingsForm } from './field-settings';

interface Shared {
  known: Known;
  pages: boolean;
  canEdit: boolean;
  problems: Map<string, string[]>;
  /** How many items hold a value, by the field's saved path */
  usage: Record<string, number> | null;
  open: ReadonlySet<string>;
  onToggle: (uid: string) => void;
  /** Changes the whole draft */
  edit: (work: (draft: Draft) => Draft) => void;
}

const iconButton = 'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40';

function FieldRow({ field, index, last, onMove, onRemove, ...shared }: Shared & { field: DraftField; index: number; last: boolean; onMove: (uid: string, to: number) => void; onRemove: (uid: string) => void }) {
  const { canEdit, problems, usage, open, onToggle, edit } = shared;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: field.uid, disabled: !canEdit });
  const wrong = problems.get(field.uid) ?? [];
  const name = field.def.name?.trim() || field.key || 'New field';
  const isOpen = open.has(field.uid);
  const nested = nestedIn(field);
  const held = field.was === null ? undefined : usage?.[field.was];
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn('rounded-lg border bg-card', isDragging && 'z-10 opacity-60', wrong.length > 0 && 'border-destructive/60')} data-field={field.key}>
      <div className="flex items-center gap-1 p-1">
        {canEdit && (
          <button type="button" className={cn(iconButton, 'hidden cursor-grab touch-none sm:inline-flex')} aria-label={`Drag to reorder: ${name}`} {...attributes} {...listeners}>
            <GripVertical className="h-4 w-4" aria-hidden />
          </button>
        )}
        <button type="button" id={`${field.uid}-toggle`} aria-expanded={isOpen} aria-describedby={wrong.length ? `${field.uid}-wrong` : undefined} onClick={() => onToggle(field.uid)} className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left hover:bg-muted/60">
          {isOpen ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />}
          <span className="min-w-0 flex-1 py-1.5">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="truncate font-medium">{name}</span>
              <Badge variant="secondary">{kindLabel(field.def.type)}</Badge>
              {field.def.required && <Badge variant="outline">Required</Badge>}
              {field.was === null && <Badge>New</Badge>}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              <span className="font-mono">{field.key}</span>
              {held !== undefined && ` · ${held === 0 ? 'no values yet' : `filled in on ${held.toLocaleString('en-US')}`}`}
            </span>
          </span>
        </button>
        {canEdit && (
          <>
            <button type="button" className={iconButton} aria-label={`Move up: ${name}`} disabled={index === 0} onClick={() => onMove(field.uid, index - 1)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
            <button type="button" className={iconButton} aria-label={`Move down: ${name}`} disabled={last} onClick={() => onMove(field.uid, index + 1)}><ArrowDown className="h-4 w-4" aria-hidden /></button>
            <button type="button" className={cn(iconButton, 'hover:text-destructive')} aria-label={`Remove: ${name}`} onClick={() => onRemove(field.uid)}><Trash2 className="h-4 w-4" aria-hidden /></button>
          </>
        )}
      </div>
      {wrong.length > 0 && <ul id={`${field.uid}-wrong`} className="px-4 pb-2 text-sm text-destructive">{wrong.map((w) => <li key={w}>{w}</li>)}</ul>}
      {isOpen && (
        <div className="space-y-4 border-t p-4">
          <fieldset disabled={!canEdit} className="min-w-0">
            <FieldSettingsForm
              field={field} known={shared.known} pages={shared.pages} wrong={wrong}
              onLabel={(label) => edit((d) => updateLabel(d, field.uid, label))} onKey={(key) => edit((d) => updateKey(d, field.uid, key))} onSettings={(s) => edit((d) => updateDef(d, field.uid, s))}
            />
          </fieldset>
          {nested && (
            <div className="space-y-2 rounded-md bg-muted/40 p-3">
              <h3 className="text-sm font-medium">{field.def.type === 'repeater' ? `Fields of each entry in ${name}` : `Fields of ${name}`}</h3>
              <FieldList {...shared} list={nested} into={field.uid} inside={name} />
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** A list of fields that can be dragged, or moved with the arrows, and the fields inside them. */
export function FieldList({ list, into = null, inside, ...shared }: Shared & { list: Draft; into?: string | null; inside?: string }) {
  const [adding, setAdding] = useState(false);
  /** Read out when a field is moved with the arrows */
  const [moved, setMoved] = useState('');
  /** The field that was just added: its label gets the keyboard when the dialog is gone */
  const added = useRef<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const nameOf = (uid: UniqueIdentifier) => { const f = list.find((x) => x.uid === uid); return f ? f.def.name?.trim() || f.key || 'New field' : 'The field'; };
  const place = (uid: UniqueIdentifier) => `position ${list.findIndex((f) => f.uid === uid) + 1} of ${list.length}`;
  // In words a person knows: the library's own speak of "draggable item f8"
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}, at ${place(active.id)}.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} is at ${place(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `${nameOf(active.id)} was put at ${place(over.id)}.` : `${nameOf(active.id)} was put back.`),
    onDragCancel: ({ active }) => `Moving ${nameOf(active.id)} was cancelled.`,
  };
  const drop = ({ active, over }: DragEndEvent) => {
    if (over && active.id !== over.id) shared.edit((d) => moveField(d, String(active.id), list.findIndex((f) => f.uid === over.id)));
  };
  const move = (uid: string, to: number) => {
    shared.edit((d) => moveField(d, uid, to));
    setMoved(`${nameOf(uid)} moved to position ${to + 1} of ${list.length}.`);
  };
  const remove = (uid: string) => {
    const at = list.findIndex((f) => f.uid === uid);
    const next = list[at + 1] ?? list[at - 1];
    shared.edit((d) => removeField(d, uid));
    setMoved(`${nameOf(uid)} removed.`);
    // The button that was pressed is gone: the next field, or the way to add one, takes the keyboard
    setTimeout(() => (next ? document.getElementById(`${next.uid}-toggle`) : addButton.current)?.focus(), 0);
  };
  const add = (type: FieldKind) => {
    const field = blankField(type);
    shared.edit((d) => addField(d, into, field));
    shared.onToggle(field.uid);
    added.current = field.uid;
    setAdding(false);
  };
  const toNewField = (e: Event) => {
    const label = added.current && document.getElementById(`${added.current}-label`);
    added.current = null;
    e.preventDefault();
    // No field was chosen: back to the button that opened the dialog
    if (!label) return addButton.current?.focus();
    label.focus();
    label.scrollIntoView?.({ block: 'center' });
  };
  return (
    <div className="space-y-2">
      {list.length === 0 && <p className="text-sm text-muted-foreground">No fields yet.</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop} accessibility={{ announcements, screenReaderInstructions: { draggable: 'To move this field, press space, use the arrow keys, and press space again. Escape cancels.' } }}>
        <SortableContext items={list.map((f) => f.uid)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-2" aria-label={inside ? `Fields of ${inside}` : 'Fields'}>
            {list.map((f, i) => <FieldRow key={f.uid} field={f} index={i} last={i === list.length - 1} onMove={move} onRemove={remove} {...shared} />)}
          </ol>
        </SortableContext>
      </DndContext>
      {shared.canEdit && (
        <Button ref={addButton} type="button" variant="outline" className="h-11" onClick={() => setAdding(true)}>
          <Plus className="mr-2 h-4 w-4" aria-hidden /> {inside ? `Add a field to ${inside}` : 'Add a field'}
        </Button>
      )}
      <p className="sr-only" aria-live="polite">{moved}</p>
      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" onCloseAutoFocus={toNewField}>
          <DialogHeader>
            <DialogTitle>What kind of field?</DialogTitle>
            <DialogDescription>You give it a label and settings next.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            {FIELD_KINDS.filter((k) => shared.pages || !k.pagesOnly).map((k) => (
              <button key={k.type} type="button" onClick={() => add(k.type)} className="min-h-[44px] rounded-md border p-3 text-left hover:border-primary hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="block font-medium">{k.label}</span>
                <span className="block text-sm text-muted-foreground">{k.hint}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
