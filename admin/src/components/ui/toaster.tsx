'use client';

/**
 * Minimal toasts: call `toast.success('Saved')` anywhere; mount <Toaster /> once.
 * Announced politely to screen readers (errors assertively).
 */
import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { cn } from '@/lib/utils';

type Kind = 'success' | 'error' | 'info';
interface ToastItem {
  id: number;
  kind: Kind;
  title: string;
  description?: string;
  action?: { label: string; onClick: () => void };
}

type Listener = (items: ToastItem[]) => void;
let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l(items));

function push(kind: Kind, title: string, opts: { description?: string; action?: ToastItem['action']; duration?: number } = {}) {
  const id = nextId++;
  items = [...items.slice(-3), { id, kind, title, ...(opts.description && { description: opts.description }), ...(opts.action && { action: opts.action }) }];
  emit();
  const duration = opts.duration ?? (kind === 'error' ? 7000 : 4000);
  if (typeof window !== 'undefined') window.setTimeout(() => dismiss(id), duration);
  return id;
}

export function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

export const toast = {
  success: (title: string, opts?: Parameters<typeof push>[2]) => push('success', title, opts),
  error: (title: string, opts?: Parameters<typeof push>[2]) => push('error', title, opts),
  info: (title: string, opts?: Parameters<typeof push>[2]) => push('info', title, opts),
};

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info };

export function Toaster() {
  const [list, setList] = useState<ToastItem[]>(items);
  useEffect(() => {
    listeners.add(setList);
    return () => {
      listeners.delete(setList);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2" aria-live="polite" role="status">
      {list.map((t) => {
        const Icon = ICON[t.kind];
        return (
          <div
            key={t.id}
            role={t.kind === 'error' ? 'alert' : undefined}
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-lg border bg-card p-4 text-card-foreground shadow-lg animate-in fade-in-0 slide-in-from-bottom-2',
              t.kind === 'error' && 'border-destructive/50'
            )}
          >
            <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', t.kind === 'success' ? 'text-green-600 dark:text-green-400' : t.kind === 'error' ? 'text-destructive' : 'text-primary')} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{t.title}</p>
              {t.description && <p className="mt-1 text-sm text-muted-foreground">{t.description}</p>}
              {t.action && (
                <button
                  type="button"
                  className="mt-2 text-sm font-medium text-primary underline-offset-4 hover:underline"
                  onClick={() => {
                    t.action!.onClick();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button type="button" onClick={() => dismiss(t.id)} className="rounded p-1 text-muted-foreground hover:text-foreground" aria-label="Dismiss notification">
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
