import { cloneElement, isValidElement, useEffect, useState, type ReactElement, type ReactNode, type SelectHTMLAttributes } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import type { FieldDef } from '@/lib/content-model/draft';
import { refusalWords } from '@/lib/content-model/words';

/** A native select at the size of the other inputs */
export function NativeSelect({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn('h-11 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60', className)} {...props} />;
}

export function Setting({ id, label, hint, children, className, describedBy }: { id: string; label: string; hint?: ReactNode; children: ReactNode; className?: string; /** Read out with the input, before its hint: what is wrong with it */ describedBy?: string | undefined }) {
  // The hint is read out with the input
  const described = [describedBy, hint ? `${id}-hint` : undefined].filter(Boolean).join(' ');
  const input = described && isValidElement(children) && children.type !== 'div' ? cloneElement(children as ReactElement<{ 'aria-describedby'?: string }>, { 'aria-describedby': described }) : children;
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {input}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Notice({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200', className)}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div className="min-w-0 space-y-1">{children}</div>
    </div>
  );
}

/** Why something was refused, in the words of this screen, with everything that is wrong */
export function Problem({ error, fields, onRetry }: { error: unknown; /** What was sent, to name the field a problem is in */ fields?: FieldDef[] | undefined; onRetry?: (() => void) | undefined }) {
  if (!error) return null;
  const { message, problems } = refusalWords(error, fields);
  return (
    <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
      <p>{message}</p>
      {problems.length > 0 && <ul className="mt-1 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {onRetry && <Button type="button" variant="outline" className="mt-2 h-11 text-foreground" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export type Environment = { name: string; type: string } | null;
export const outsideDevelopment = (environment: Environment): environment is { name: string; type: string } => environment !== null && environment.type !== 'DEVELOPMENT';

/** Outside Development a change to the model is confirmed (spec 079, decision 3). Nothing in Development */
export function DirectChange({ environment, sure, onChange }: { environment: Environment; sure: boolean; onChange: (sure: boolean) => void }) {
  if (!outsideDevelopment(environment)) return null;
  return (
    <label className="flex min-h-[44px] items-start gap-2 rounded-md border p-3 text-sm">
      <Checkbox checked={sure} onCheckedChange={(on) => onChange(on === true)} className="mt-0.5" />
      <span>Change <strong>{environment.name}</strong> directly. Usually you make changes in Development and bring them here with Copy and sync.</span>
    </label>
  );
}

/**
 * Gives the keyboard back to where it was when a dialog that is shown without a trigger goes away. Call it in the
 * dialog's own component: it remembers what had focus when that was first rendered.
 */
export function useFocusBack() {
  const [from] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => () => {
    // After the dialog has let go of it
    setTimeout(() => { if (from?.isConnected && (document.activeElement === document.body || !document.activeElement)) from.focus(); }, 0);
  }, [from]);
}

/** `useFocusBack` for a dialog of another component: put it inside what that dialog shows while it is open */
export function FocusBack() {
  useFocusBack();
  return null;
}
