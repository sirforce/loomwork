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
import { cmsApi, CMSApiError, type Author, type Category } from '@/lib/cms-api';

const NO_AUTHORS = 'Every post needs an author, and this environment has none yet. Import a sample or add an author through the API first.';

interface CreatePostDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  authors: Author[];
  categories: Category[];
  onPostCreated?: () => void;
}

export function CreatePostDialog({
  open,
  onOpenChange,
  authors,
  categories,
  onPostCreated,
}: CreatePostDialogProps) {
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [authorSlug, setAuthorSlug] = useState<string>('');
  const [categorySlug, setCategorySlug] = useState<string>('');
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

  // Every post has an author (the API requires one): default to the first
  const author = authorSlug || authors[0]?.slug || '';

  async function handleCreate() {
    if (!title || !slug) {
      setError('Title and slug are required');
      return;
    }
    if (!author) {
      setError(NO_AUTHORS);
      return;
    }

    setCreating(true);
    setError(null);

    try {
      await cmsApi.createPost({
        title,
        slug,
        status: 'draft',
        author,
        ...(categorySlug && { categories: [categorySlug] }),
      });

      onPostCreated?.();

      // Navigate to editor
      router.push(`/content/posts/${slug}`);

      // Reset form
      setTitle('');
      setSlug('');
      setAuthorSlug('');
      setCategorySlug('');
      onOpenChange(false);
    } catch (err) {
      // The API says why (a slug that is taken, an unknown author): show it
      setError(
        err instanceof CMSApiError && err.status < 500
          ? err.message
          : 'Failed to create post. Please try again.'
      );
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create New Post</DialogTitle>
          <DialogDescription>
            Add a new blog post
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="post-title">Post Title</Label>
            <Input
              id="post-title"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              placeholder="My New Post"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="post-slug">URL Slug</Label>
            <Input
              id="post-slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              placeholder="my-new-post"
            />
            <p className="text-sm text-muted-foreground">
              This will be used in the post URL
            </p>
          </div>

          <div className="space-y-2">
            <Label>Author</Label>
            {authors.length === 0 && <p className="text-sm text-muted-foreground">{NO_AUTHORS}</p>}
            <Select value={author || undefined} onValueChange={setAuthorSlug} disabled={authors.length === 0}>
              <SelectTrigger aria-label="Author">
                <SelectValue placeholder="Select an author" />
              </SelectTrigger>
              <SelectContent>
                {authors.map((author) => (
                  <SelectItem key={author.slug} value={author.slug}>
                    {author.first_name} {author.last_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Category</Label>
            <Select value={toSelectValue(categorySlug)} onValueChange={(v) => setCategorySlug(fromSelectValue(v))}>
              <SelectTrigger>
                <SelectValue placeholder="Select a category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Uncategorized</SelectItem>
                {categories.map((cat) => (
                  <SelectItem key={cat.slug} value={cat.slug}>
                    {cat.name}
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
          <Button onClick={handleCreate} disabled={creating || authors.length === 0}>
            {creating ? 'Creating...' : 'Create Post'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
