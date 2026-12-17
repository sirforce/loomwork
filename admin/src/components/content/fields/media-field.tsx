'use client';

import { useState } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { FieldProps } from './types';

export function MediaField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');

  const imageUrl = value as string | null;

  function handleSelectUrl() {
    if (urlInput) {
      onChange(urlInput);
      setUrlInput('');
      setIsDialogOpen(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-500 ml-1">*</span>}
      </Label>

      {imageUrl ? (
        <div className="relative group">
          <img
            src={imageUrl}
            alt=""
            className="w-full h-48 object-cover rounded-lg border"
          />
          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 rounded-lg">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setIsDialogOpen(true)}
              disabled={disabled}
            >
              Replace
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => onChange(null)}
              disabled={disabled}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="w-full h-32 border-dashed"
          onClick={() => setIsDialogOpen(true)}
          disabled={disabled}
        >
          <ImagePlus className="mr-2 h-4 w-4" />
          Select Image
        </Button>
      )}

      {field.description && (
        <p className="text-sm text-muted-foreground">{field.description}</p>
      )}
      {error && <p className="text-sm text-red-500">{error}</p>}

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Select Media</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Image URL</Label>
              <Input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com/image.jpg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleSelectUrl} disabled={!urlInput}>
                Select
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
