'use client';

import { useState } from 'react';
import { AlertTriangle, Copy, BookOpen, Pencil } from 'lucide-react';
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

interface CreateKeyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId: string;
  environmentId: string;
  environmentName: string;
  onKeyCreated?: () => void;
}

interface CreatedKeyData {
  key: string;
  record: {
    id: string;
    name: string;
    type: string;
  };
}

export function CreateKeyDialog({
  open,
  onOpenChange,
  tenantId,
  environmentId,
  environmentName,
  onKeyCreated,
}: CreateKeyDialogProps) {
  const [step, setStep] = useState<'form' | 'created'>('form');
  const [createdKey, setCreatedKey] = useState<CreatedKeyData | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<'READ' | 'WRITE'>('READ');
  const [expiresIn, setExpiresIn] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function reset() {
    setStep('form');
    setCreatedKey(null);
    setName('');
    setType('READ');
    setExpiresIn('');
    setError(null);
    setCopied(false);
  }

  function handleClose(isOpen: boolean) {
    if (!isOpen) {
      reset();
    }
    onOpenChange(isOpen);
  }

  async function handleCreate() {
    if (!name.trim()) {
      setError('Key name is required');
      return;
    }

    setCreating(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/tenants/${tenantId}/environments/${environmentId}/api-keys`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name.trim(),
            type,
            expiresInDays: expiresIn ? parseInt(expiresIn, 10) : null,
          }),
        }
      );

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || 'Failed to create API key');
        return;
      }

      const data = await response.json();
      setCreatedKey(data);
      setStep('created');
      onKeyCreated?.();
    } catch {
      setError('Failed to create API key');
    } finally {
      setCreating(false);
    }
  }

  async function handleCopy() {
    if (createdKey) {
      await navigator.clipboard.writeText(createdKey.key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  if (step === 'created' && createdKey) {
    return (
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>API Key Created</DialogTitle>
            <DialogDescription>
              Make sure to copy this key now. You won&apos;t be able to see it again!
            </DialogDescription>
          </DialogHeader>

          <div className="bg-amber-50 dark:bg-amber-950 border border-amber-200 dark:border-amber-800 rounded-lg p-4 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
            <div className="text-sm text-amber-800 dark:text-amber-200">
              <p className="font-medium">This key will only be shown once</p>
              <p className="mt-1">Store it securely. If you lose it, you&apos;ll need to create a new key.</p>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Your API Key</Label>
            <div className="relative">
              <Input
                value={createdKey.key}
                readOnly
                className="pr-20 font-mono text-sm"
              />
              <Button
                size="sm"
                variant="ghost"
                className="absolute right-1 top-1"
                onClick={handleCopy}
              >
                <Copy className="h-4 w-4 mr-1" />
                {copied ? 'Copied!' : 'Copy'}
              </Button>
            </div>
          </div>

          <DialogFooter>
            <Button onClick={() => handleClose(false)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create API Key</DialogTitle>
          <DialogDescription>
            Create a new key for {environmentName}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error && (
            <div className="text-sm text-destructive bg-destructive/10 p-3 rounded-md">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="key-name">Key Name</Label>
            <Input
              id="key-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My API Key"
            />
            <p className="text-sm text-muted-foreground">
              A descriptive name to identify this key
            </p>
          </div>

          <div className="space-y-2">
            <Label>Key Type</Label>
            <Select value={type} onValueChange={(v) => setType(v as 'READ' | 'WRITE')}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="READ">
                  <div className="flex items-center gap-2">
                    <BookOpen className="h-4 w-4 text-blue-500" />
                    <div>
                      <div className="font-medium">Read Key</div>
                      <div className="text-xs text-muted-foreground">
                        Can read content, safe for frontend use
                      </div>
                    </div>
                  </div>
                </SelectItem>
                <SelectItem value="WRITE">
                  <div className="flex items-center gap-2">
                    <Pencil className="h-4 w-4 text-amber-500" />
                    <div>
                      <div className="font-medium">Write Key</div>
                      <div className="text-xs text-muted-foreground">
                        Can create/update/delete content, keep secret
                      </div>
                    </div>
                  </div>
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label>Expiration (Optional)</Label>
            <Select value={expiresIn || 'never'} onValueChange={(v) => setExpiresIn(v === 'never' ? '' : v)}>
              <SelectTrigger>
                <SelectValue placeholder="Never expires" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="never">Never expires</SelectItem>
                <SelectItem value="30">30 days</SelectItem>
                <SelectItem value="90">90 days</SelectItem>
                <SelectItem value="180">180 days</SelectItem>
                <SelectItem value="365">1 year</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)}>
            Cancel
          </Button>
          <Button onClick={handleCreate} disabled={creating}>
            {creating ? 'Creating...' : 'Create Key'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
