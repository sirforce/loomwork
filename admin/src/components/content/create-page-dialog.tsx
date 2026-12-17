'use client';

import { NONE, toSelectValue, fromSelectValue } from '@/lib/select-value';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cmsApi, type PageType } from '@/lib/cms-api';

interface CreatePageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pageTypes: PageType[];
  onPageCreated?: () => void;
}

export function CreatePageDialog({
  open,
  onOpenChange,
  pageTypes,
  onPageCreated,
}: CreatePageDialogProps) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [pageType, setPageType] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function generateSlug(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function handleTitleChange(value: string) {
    setTitle(value);
    if (!slug || slug === generateSlug(title)) {
      setSlug(generateSlug(value));
    }
  }

  async function handleCreate() {
    if (!title || !slug) {
      setError('Title and slug are required');
      return;
    }

    setCreating(true);
    setError(null);

    try {
      await cmsApi.createPage({
        page_type: pageType || null,
        slug,
        status: 'draft',
        fields: {
          title,
        },
      });

      onPageCreated?.();

      // Navigate to editor
      router.push(`/content/pages/${pageType || '*'}/${slug}`);

      // Reset form
      setTitle('');
      setSlug('');
      setPageType('');
      onOpenChange(false);
    } catch (err) {
      console.error('Failed to create page:', err);
      setError('Failed to create page. Please try again.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create New Page</DialogTitle>
          <DialogDescription>
            Add a new page to your content
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="page-title">Page Title</Label>
            <Input
              id="page-title"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="My New Page"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="page-slug">URL Slug</Label>
            <Input
              id="page-slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              placeholder="my-new-page"
            />
            <p className="text-sm text-muted-foreground">
              This will be used in the page URL
            </p>
          </div>

          <div className="space-y-2">
            <Label>Page Type</Label>
            <Select value={toSelectValue(pageType)} onValueChange={(v) => setPageType(fromSelectValue(v))}>
              <SelectTrigger>
                <SelectValue placeholder="Single Page (no type)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Single Page</SelectItem>
                {pageTypes.map((pt) => (
                  <SelectItem key={pt.slug} value={pt.slug}>
                    {pt.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={creating}>
            {creating ? 'Creating...' : 'Create Page'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
