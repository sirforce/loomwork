'use client';

import { useState, type ReactNode } from 'react';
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

export interface DeleteConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmText?: string;
  /** Something more to read or tick before deleting, shown above the buttons */
  children?: ReactNode;
  /** False while what `children` asks for is not done yet */
  ready?: boolean;
}

export function DeleteConfirmDialog({
  open,
  onOpenChange,
  onConfirm,
  title,
  description,
  confirmText,
  children,
  ready = true,
}: DeleteConfirmDialogProps) {
  const [inputValue, setInputValue] = useState('');
  // If no confirmText provided, skip the input confirmation
  const isConfirmed = ready && (confirmText ? inputValue === confirmText : true);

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
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>

        {confirmText && (
          <div className="my-4">
            <Label htmlFor="confirm">
              Type <span className="font-mono font-semibold">{confirmText}</span> to
              confirm
            </Label>
            <Input
              id="confirm"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={confirmText}
              className="mt-2 h-11"
            />
          </div>
        )}
        {children}

        <AlertDialogFooter>
          <AlertDialogCancel className="h-11">Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={!isConfirmed}
            onClick={handleConfirm}
            className="h-11 bg-red-600 hover:bg-red-700"
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
