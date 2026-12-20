'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Sidebar } from './sidebar';
import type { TenantRole } from '@/types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role?: TenantRole | null;
  isSuperAdmin?: boolean;
}

/**
 * The menu on a phone or a narrow window: a drawer from the left that covers the page, closes on a link, on
 * Escape and on a tap outside, and gives the page back its focus.
 */
export function MobileNav({ open, onOpenChange, role, isSuperAdmin }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 lg:hidden" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-0 z-50 flex w-[min(20rem,85vw)] flex-col bg-sidebar shadow-xl outline-none data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:animate-in data-[state=open]:slide-in-from-left lg:hidden"
        >
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <Dialog.Close className="absolute right-2 top-1.5 inline-flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground" aria-label="Close menu">
            <X className="h-5 w-5" />
          </Dialog.Close>
          <Sidebar role={role ?? null} {...(isSuperAdmin !== undefined && { isSuperAdmin })} onNavigate={() => onOpenChange(false)} className="w-full border-r-0" />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
