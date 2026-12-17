'use client';

import { useState } from 'react';
import {
  CheckCircle,
  XCircle,
  AlertTriangle,
  FileArchive,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Checkbox } from '@/components/ui/checkbox';
import type { BackupManifest, BackupValidation } from '@/lib/backup';

interface RestoreDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  backup?: {
    id: string;
    filename: string;
    manifest: BackupManifest;
  };
  onRestore: (backupId: string, options: { force: boolean }) => Promise<void>;
  onValidate?: (file: File) => Promise<BackupValidation>;
}

export function RestoreDialog({
  open,
  onOpenChange,
  backup,
  onRestore,
  onValidate,
}: RestoreDialogProps) {
  const [validation, setValidation] = useState<BackupValidation | null>(null);
  const [_file, setFile] = useState<File | null>(null);
  const [forceRestore, setForceRestore] = useState(false);
  const [restoring, setRestoring] = useState(false);

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile || !onValidate) return;

    setFile(selectedFile);
    try {
      const result = await onValidate(selectedFile);
      setValidation(result);
    } catch {
      setValidation(null);
    }
  }

  async function handleRestore() {
    if (!backup) return;

    setRestoring(true);
    try {
      await onRestore(backup.id, { force: forceRestore });
      onOpenChange(false);
    } finally {
      setRestoring(false);
    }
  }

  // Use backup manifest if available, otherwise use validation manifest
  const manifest = backup?.manifest || validation?.manifest;
  const canRestore = backup || (validation && (validation.valid || forceRestore));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Restore from Backup</DialogTitle>
          <DialogDescription>
            This will overwrite all existing content. This action cannot be
            undone.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* File upload (only if no backup is selected) */}
          {!backup && (
            <div>
              <Label>Backup File</Label>
              <div className="mt-2">
                <Input
                  type="file"
                  accept=".zip,.cms.zip"
                  onChange={handleFileSelect}
                />
              </div>
            </div>
          )}

          {/* Selected backup info */}
          {backup && (
            <div className="flex items-center gap-3 p-4 rounded-lg bg-muted">
              <FileArchive className="h-8 w-8 text-muted-foreground" />
              <div>
                <p className="font-mono text-sm">{backup.filename}</p>
                <p className="text-sm text-muted-foreground">
                  Created{' '}
                  {new Date(backup.manifest.createdAt).toLocaleDateString()}
                </p>
              </div>
            </div>
          )}

          {/* Validation Results */}
          {validation && (
            <div className="space-y-4">
              {/* Checksum Status */}
              <div
                className={`flex items-center gap-2 p-3 rounded-lg ${
                  validation.checksumValid
                    ? 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-400'
                    : 'bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-400'
                }`}
              >
                {validation.checksumValid ? (
                  <CheckCircle className="h-5 w-5" />
                ) : (
                  <XCircle className="h-5 w-5" />
                )}
                <span>
                  {validation.checksumValid
                    ? 'Checksum verified - file is intact'
                    : 'Checksum mismatch - file may be corrupted!'}
                </span>
              </div>

              {/* Version Compatibility */}
              <div
                className={`flex items-center gap-2 p-3 rounded-lg ${
                  validation.versionCompatible
                    ? 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-400'
                    : 'bg-yellow-50 text-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-400'
                }`}
              >
                {validation.versionCompatible ? (
                  <CheckCircle className="h-5 w-5" />
                ) : (
                  <AlertTriangle className="h-5 w-5" />
                )}
                <span>
                  Backup version: {validation.manifest?.version}
                  {!validation.versionCompatible && (
                    <span className="block text-sm">
                      May not be fully compatible with current version
                    </span>
                  )}
                </span>
              </div>

              {/* Warnings */}
              {validation.warnings.length > 0 && (
                <Alert>
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>Warnings</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-4 mt-2">
                      {validation.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}

              {/* Errors */}
              {validation.errors.length > 0 && (
                <Alert variant="destructive">
                  <XCircle className="h-4 w-4" />
                  <AlertTitle>Errors</AlertTitle>
                  <AlertDescription>
                    <ul className="list-disc pl-4 mt-2">
                      {validation.errors.map((e, i) => (
                        <li key={i}>{e}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}

          {/* Content Summary */}
          {manifest && (
            <div className="border rounded-lg p-4">
              <h4 className="font-medium mb-2">Backup Contents</h4>
              <div className="grid grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-muted-foreground">Pages</span>
                  <p className="font-medium">{manifest.counts.pages}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Posts</span>
                  <p className="font-medium">{manifest.counts.posts}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Collections</span>
                  <p className="font-medium">{manifest.counts.collectionItems}</p>
                </div>
                <div>
                  <span className="text-muted-foreground">Media</span>
                  <p className="font-medium">{manifest.counts.media}</p>
                </div>
              </div>
            </div>
          )}

          {/* Force restore option */}
          {validation && !validation.valid && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="force"
                checked={forceRestore}
                onCheckedChange={(checked) => setForceRestore(checked === true)}
              />
              <Label htmlFor="force" className="text-sm">
                Force restore despite errors (not recommended)
              </Label>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleRestore}
            disabled={!canRestore || restoring}
          >
            {restoring ? 'Restoring...' : 'Restore Backup'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
