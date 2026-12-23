'use client';

import { useState } from 'react';
import { ImageIcon, ImagePlus, X } from 'lucide-react';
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

/** URLs a browser can show; anything else (a `media:` reference, a bare file name) gets a placeholder. */
function isDisplayable(url: string): boolean {
  return /^(https?:\/\/|\/|data:image\/|blob:)/i.test(url);
}

/** "https://…/media/cafe-counter.jpg?x=1" or "media:cafe-counter.jpg" -> "cafe-counter.jpg" */
export function mediaFileName(url: string): string {
  const path = url.replace(/^media:/, '').split(/[?#]/)[0] ?? '';
  const name = path.split('/').filter(Boolean).pop() ?? path;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** Media values as a list: a gallery is a list of URLs, a single image one URL. */
function toUrls(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return list.filter((v): v is string => typeof v === 'string' && v.length > 0);
}

/** A thumbnail that never shows a broken-image box: unknown or failing URLs show the file name. */
function Thumbnail({ url, className }: { url: string; className: string }) {
  const [failed, setFailed] = useState(false);
  if (failed || !isDisplayable(url)) {
    return (
      <div className={`${className} flex flex-col items-center justify-center gap-1 bg-muted p-2 text-center text-xs text-muted-foreground`} title={url}>
        <ImageIcon className="h-5 w-5" aria-hidden="true" />
        <span className="max-w-full truncate">{mediaFileName(url)}</span>
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element -- media can live on any host
  return <img src={url} alt={mediaFileName(url)} className={`${className} object-cover`} loading="lazy" onError={() => setFailed(true)} />;
}

export function MediaField({
  field,
  value,
  onChange,
  error,
  disabled,
}: FieldProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  /** Gallery slot being replaced, or null to add */
  const [replacing, setReplacing] = useState<number | null>(null);

  const multiple = field.multiple === true;
  const urls = toUrls(value);

  function open(index: number | null) {
    setReplacing(index);
    setIsDialogOpen(true);
  }

  function handleSelectUrl() {
    if (!urlInput) return;
    if (multiple) {
      onChange(replacing === null ? [...urls, urlInput] : urls.map((u, i) => (i === replacing ? urlInput : u)));
    } else {
      onChange(urlInput);
    }
    setUrlInput('');
    setIsDialogOpen(false);
  }

  const imageUrl = urls[0] ?? null;

  return (
    <div className="space-y-2">
      <Label>
        {field.name}
        {field.required && <span className="text-red-700 dark:text-red-400 ml-1">*</span>}
      </Label>

      {multiple ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {urls.map((url, index) => (
            <div key={`${index}-${url}`} className="relative group overflow-hidden rounded-lg border">
              <Thumbnail url={url} className="h-28 w-full" />
              <div className="absolute right-1 top-1 flex gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
                <Button size="sm" variant="secondary" onClick={() => open(index)} disabled={disabled} aria-label={`Replace image ${index + 1}`}>
                  Replace
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => onChange(urls.filter((_, i) => i !== index))}
                  disabled={disabled}
                  aria-label={`Remove image ${index + 1}`}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          <Button
            variant="outline"
            className="h-28 w-full border-dashed"
            onClick={() => open(null)}
            disabled={disabled}
          >
            <ImagePlus className="mr-2 h-4 w-4" />
            Add image
          </Button>
        </div>
      ) : imageUrl ? (
        <div className="relative group overflow-hidden rounded-lg border">
          <Thumbnail url={imageUrl} className="w-full h-48" />
          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity flex items-center justify-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => open(null)}
              disabled={disabled}
            >
              Replace
            </Button>
            <Button
              size="sm"
              variant="destructive"
              onClick={() => onChange(null)}
              disabled={disabled}
              aria-label="Remove image"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="w-full h-32 border-dashed"
          onClick={() => open(null)}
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
                type="url"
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
