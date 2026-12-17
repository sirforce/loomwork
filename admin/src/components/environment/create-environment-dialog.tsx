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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface CreateEnvironmentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  onEnvironmentCreated?: () => void;
}

export function CreateEnvironmentDialog({
  open,
  onOpenChange,
  tenantId,
  onEnvironmentCreated,
}: CreateEnvironmentDialogProps) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [type, setType] = useState<string>('DEVELOPMENT');
  const [createDefaultKeys, setCreateDefaultKeys] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Auto-generate slug from name
  function handleNameChange(value: string) {
    setName(value);
    if (!slug || slug === generateSlug(name)) {
      setSlug(generateSlug(value));
    }
  }

  function generateSlug(text: string): string {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  async function handleCreate() {
    if (!name || !slug || !type) {
      setError('Name, slug, and type are required');
      return;
    }

    setCreating(true);
    setError(null);

    try {
      const response = await fetch(`/api/tenants/${tenantId}/environments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          slug,
          type,
          createDefaultKeys,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to create environment');
        return;
      }

      // Reset form and close
      setName('');
      setSlug('');
      setType('DEVELOPMENT');
      setCreateDefaultKeys(true);
      onOpenChange(false);
      onEnvironmentCreated?.();
    } catch {
      setError('Failed to create environment');
    } finally {
      setCreating(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create Environment</DialogTitle>
          <DialogDescription>
            Add a new environment for this tenant
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="env-name">Name</Label>
            <Input
              id="env-name"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="QA"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="env-slug">Slug</Label>
            <Input
              id="env-slug"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              placeholder="qa"
            />
            <p className="text-sm text-muted-foreground">
              Used in API URLs and switching
            </p>
          </div>

          <div className="space-y-2">
            <Label>Type</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger>
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="DEVELOPMENT">
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-green-500" />
                    Development
                  </span>
                </SelectItem>
                <SelectItem value="STAGING">
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                    Staging
                  </span>
                </SelectItem>
                <SelectItem value="PRODUCTION">
                  <span className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-red-500" />
                    Production
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center space-x-2">
            <Checkbox
              id="createKeys"
              checked={createDefaultKeys}
              onCheckedChange={(checked) =>
                setCreateDefaultKeys(checked === true)
              }
            />
            <Label htmlFor="createKeys" className="font-normal">
              Create default API keys (Read + Write)
            </Label>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={creating}>
            {creating ? 'Creating...' : 'Create Environment'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
