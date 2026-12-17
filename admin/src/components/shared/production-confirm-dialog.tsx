'use client';

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface ProductionConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  action: string;
  title?: string;
  confirmText?: string;
}

export function ProductionConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  action,
  title = 'Production Environment',
  confirmText = 'PRODUCTION',
}: ProductionConfirmDialogProps) {
  const [inputValue, setInputValue] = useState('');
  const isConfirmed = inputValue === confirmText;

  function handleConfirm() {
    if (isConfirmed) {
      setInputValue('');
      onConfirm();
      onOpenChange(false);
    }
  }

  function handleOpenChange(newOpen: boolean) {
    if (!newOpen) {
      setInputValue('');
    }
    onOpenChange(newOpen);
  }

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-red-500" />
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription>
            You are about to <strong>{action}</strong> in the{' '}
            <span className="text-red-600 font-semibold">Production</span>{' '}
            environment. This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="my-4">
          <Label htmlFor="confirm">Type {confirmText} to confirm</Label>
          <Input
            id="confirm"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder={confirmText}
            className="mt-2"
          />
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!isConfirmed}
            onClick={handleConfirm}
            className="bg-red-600 hover:bg-red-700"
          >
            Confirm
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
