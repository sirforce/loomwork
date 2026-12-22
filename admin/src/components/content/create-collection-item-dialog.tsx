'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cmsApi, type Collection } from '@/lib/cms-api';
import { refusalFrom } from '@/lib/content-refusal';
import { renderField } from '@/components/content/fields';

interface CreateCollectionItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collection: Collection;
  onItemCreated?: () => void;
}

export function CreateCollectionItemDialog({
  open,
  onOpenChange,
  collection,
  onItemCreated,
}: CreateCollectionItemDialogProps) {
  const [fields, setFields] = useState<Record<string, unknown>>({});
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleFieldChange(key: string, value: unknown) {
    setFields((prev) => ({
      ...prev,
      [key]: value,
    }));
  }

  async function handleCreate() {
    setCreating(true);
    setError(null);

    try {
      await cmsApi.createCollectionItem(collection.key, {
        fields,
      });

      onItemCreated?.();

      // Reset form
      setFields({});
      onOpenChange(false);
    } catch (err) {
      console.error('Failed to create item:', err);
      setError(refusalFrom(err)?.problems.map((p) => p.message).join('; ') ?? 'Failed to create item. Please try again.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Add {collection.name} Item</DialogTitle>
          <DialogDescription>
            Add a new item to the {collection.name} collection
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          {collection.fields.map((field) => (
            <div key={field.key}>
              {renderField(
                field,
                fields[field.key],
                (value) => handleFieldChange(field.key, value)
              )}
            </div>
          ))}

          {collection.fields.length === 0 && (
            <p className="text-muted-foreground">
              No fields defined for this collection
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={creating}>
            {creating ? 'Creating...' : 'Create Item'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
