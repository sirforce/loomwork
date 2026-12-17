'use client';

import { useState } from 'react';
import {
  Download,
  Trash2,
  RotateCcw,
  FileArchive,
  Calendar,
  HardDrive,
  User,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import type { BackupManifest } from '@/lib/backup';

interface BackupListItem {
  id: string;
  level: string;
  filename: string;
  size: number;
  manifest: BackupManifest;
  createdAt: string;
  createdBy: { email: string; name: string | null } | null;
}

interface BackupListProps {
  backups: BackupListItem[];
  onRestore: (backup: BackupListItem) => void;
  onDelete: (backupId: string) => void;
  onDownload: (backupId: string) => void;
  loading?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleString();
}

export function BackupList({
  backups,
  onRestore,
  onDelete,
  onDownload,
}: BackupListProps) {
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleDelete(backupId: string) {
    setDeletingId(backupId);
    try {
      await onDelete(backupId);
    } finally {
      setDeletingId(null);
    }
  }

  if (backups.length === 0) {
    return (
      <Card>
        <CardContent className="py-12">
          <div className="text-center text-muted-foreground">
            <FileArchive className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>No backups yet</p>
            <p className="text-sm">Create your first backup to get started</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {backups.map((backup) => (
        <Card key={backup.id}>
          <CardHeader className="pb-2">
            <div className="flex items-start justify-between">
              <div>
                <CardTitle className="text-base font-mono">
                  {backup.filename}
                </CardTitle>
                <CardDescription className="flex items-center gap-4 mt-1">
                  <span className="flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {formatDate(backup.createdAt)}
                  </span>
                  {backup.createdBy && (
                    <span className="flex items-center gap-1">
                      <User className="h-3 w-3" />
                      {backup.createdBy.name || backup.createdBy.email}
                    </span>
                  )}
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onDownload(backup.id)}
                >
                  <Download className="h-4 w-4 mr-1" />
                  Download
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onRestore(backup)}
                >
                  <RotateCcw className="h-4 w-4 mr-1" />
                  Restore
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" size="sm">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete Backup</AlertDialogTitle>
                      <AlertDialogDescription>
                        Are you sure you want to delete this backup? This action
                        cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => handleDelete(backup.id)}
                        className="bg-red-500 hover:bg-red-600"
                      >
                        {deletingId === backup.id ? 'Deleting...' : 'Delete'}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-6 text-sm">
              <span className="flex items-center gap-1">
                <HardDrive className="h-4 w-4 text-muted-foreground" />
                {formatBytes(backup.size)}
              </span>
              <span>Pages: {backup.manifest.counts.pages}</span>
              <span>Posts: {backup.manifest.counts.posts}</span>
              <span>Collections: {backup.manifest.counts.collectionItems}</span>
              <span>Media: {backup.manifest.counts.media}</span>
              {backup.manifest.counts.users !== undefined && (
                <span>Users: {backup.manifest.counts.users}</span>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
