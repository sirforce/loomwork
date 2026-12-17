'use client';

/**
 * Small building blocks shared by the form builder, inbox and settings:
 * native selects (accessible, good on mobile), labelled rows, a textarea,
 * a tag/list input, empty states and status badges.
 */
import * as React from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const controlClass =
  'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

export const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <select ref={ref} className={cn(controlClass, 'h-10 pr-8', className)} {...props}>
      {children}
    </select>
  )
);
NativeSelect.displayName = 'NativeSelect';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(controlClass, 'min-h-[88px]', className)} {...props} />
);
Textarea.displayName = 'Textarea';

/** A label above a control, with optional help and error text linked by aria-describedby. */
export function FieldRow({
  id,
  label,
  help,
  error,
  children,
  className,
}: {
  id: string;
  label: React.ReactNode;
  help?: React.ReactNode;
  error?: string | undefined;
  children: React.ReactElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>;
  className?: string;
}) {
  const helpId = help ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium leading-none">
        {label}
      </label>
      {React.cloneElement(children, { id, 'aria-describedby': describedBy, ...(error && { 'aria-invalid': true }) })}
      {help && (
        <p id={helpId} className="text-xs text-muted-foreground">
          {help}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** A list of short strings (emails, tags, words) edited as chips. Enter or comma adds. */
export function ListInput({
  id,
  value,
  onChange,
  placeholder,
  type = 'text',
  label,
}: {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  type?: 'text' | 'email';
  label: string;
}) {
  const [draft, setDraft] = React.useState('');
  const add = (raw: string) => {
    const parts = raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    onChange([...value, ...parts.filter((p) => !value.includes(p))]);
    setDraft('');
  };
  return (
    <div className={cn(controlClass, 'min-h-10 flex-wrap items-center gap-1.5 py-1.5')}>
      {value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">
          {v}
          <button type="button" className="rounded-full p-0.5 hover:bg-background" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        type={type === 'email' ? 'email' : 'text'}
        inputMode={type === 'email' ? 'email' : undefined}
        aria-label={label}
        className="min-w-[8rem] flex-1 bg-transparent py-1 outline-none placeholder:text-muted-foreground"
        value={draft}
        placeholder={value.length ? '' : placeholder}
        onChange={(e) => {
          if (/[,\n]/.test(e.target.value)) add(e.target.value);
          else setDraft(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add(draft);
          } else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => add(draft)}
      />
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className }: { icon: React.ComponentType<{ className?: string }>; title: string; description?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-lg border border-dashed px-6 py-12 text-center', className)}>
      <div className="mb-3 rounded-full bg-accent p-3 text-accent-foreground">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="font-display text-base font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  draft: 'bg-secondary text-secondary-foreground border-border',
  published: 'bg-green-500/15 text-green-700 border-green-500/30 dark:text-green-300',
  closed: 'bg-muted text-muted-foreground border-border',
  new: 'bg-primary/10 text-primary border-primary/30',
  in_review: 'bg-amber-500/15 text-amber-800 border-amber-500/30 dark:text-amber-200',
  in_progress: 'bg-sky-500/15 text-sky-800 border-sky-500/30 dark:text-sky-200',
  waiting: 'bg-violet-500/15 text-violet-800 border-violet-500/30 dark:text-violet-200',
  done: 'bg-green-500/15 text-green-700 border-green-500/30 dark:text-green-300',
  spam: 'bg-destructive/10 text-destructive border-destructive/30',
};

export const humanize = (s: string) => s.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', STATUS_STYLE[status] ?? 'bg-secondary text-secondary-foreground border-border', className)}>
      {humanize(status)}
    </span>
  );
}

export function formatDate(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' });
}

export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const s = Math.round((now - t) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} d ago`;
  return formatDate(iso, false);
}

/** Keyboard shortcut hint. */
export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">{children}</kbd>;
}
