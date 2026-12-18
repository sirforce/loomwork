/**
 * A dialog is never taller than the window. The restore dialog grew (report, sections, typed confirmation) until
 * its Cancel and Restore buttons were below the bottom of a laptop screen, with nothing to scroll.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription } from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';

describe('dialogs fit the window', () => {
  afterEach(cleanup);

  it('an alert dialog scrolls inside itself', () => {
    render(
      <AlertDialog open>
        <AlertDialogContent>
          <AlertDialogTitle>Restore this backup?</AlertDialogTitle>
          <AlertDialogDescription>Long content</AlertDialogDescription>
        </AlertDialogContent>
      </AlertDialog>
    );
    const cls = screen.getByRole('alertdialog').className;
    expect(cls).toContain('max-h-[calc(100dvh-2rem)]');
    expect(cls).toContain('overflow-y-auto');
  });

  it('so does a dialog', () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Restore items</DialogTitle>
          <DialogDescription>Long content</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    const cls = screen.getByRole('dialog').className;
    expect(cls).toContain('max-h-[calc(100dvh-2rem)]');
    expect(cls).toContain('overflow-y-auto');
  });
});
