'use client';

/**
 * The shell around one form: loads it, shares it with the Build, Pipeline,
 * Entries, Reports and Settings tabs, and guards unsaved changes when leaving.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertCircle, ArrowLeft, BarChart3, Hammer, Inbox, Settings2, Workflow } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Toaster } from '@/components/ui/toaster';
import { formsApi } from '@/lib/forms/api';
import type { Form, FormSettings } from '@/lib/forms/types';
import { StatusBadge } from './ui';
import { cn } from '@/lib/utils';

interface Workspace {
  form: Form;
  setForm: (f: Form) => void;
  reload: () => Promise<void>;
  /** Merge and save settings; returns the saved form. */
  saveSettings: (patch: Partial<FormSettings>) => Promise<Form>;
  /** Tabs register a check that returns true while they hold unsaved changes. */
  setDirtyCheck: (fn: (() => boolean) | null) => void;
  /** Ask before leaving when a tab has unsaved changes. */
  confirmLeave: () => boolean;
}

const Ctx = createContext<Workspace | null>(null);

export function useFormWorkspace(): Workspace {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useFormWorkspace must be used inside <FormWorkspace>');
  return ctx;
}

/** For tests and stories: provide a workspace without loading. */
export const FormWorkspaceContext = Ctx;

const TABS = [
  { href: '', label: 'Build', icon: Hammer },
  { href: '/pipeline', label: 'Pipeline', icon: Workflow },
  { href: '/entries', label: 'Entries', icon: Inbox },
  { href: '/reports', label: 'Reports', icon: BarChart3 },
  { href: '/settings', label: 'Settings', icon: Settings2 },
];

export function FormWorkspace({ id, children }: { id: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dirtyRef = useRef<(() => boolean) | null>(null);

  const reload = useCallback(async () => {
    try {
      setError(null);
      setForm(await formsApi.get(id));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current?.()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const confirmLeave = useCallback(() => {
    if (!dirtyRef.current?.()) return true;
    return window.confirm('You have unsaved changes. Leave without saving them?');
  }, []);

  const value = useMemo<Workspace | null>(() => {
    if (!form) return null;
    return {
      form,
      setForm,
      reload,
      saveSettings: async (patch) => {
        const settings = { ...form.settings, ...patch };
        const saved = await formsApi.update(form.id, { settings });
        // A settings change leaves the draft definition as it is
        const next = { ...form, ...saved, definition: form.definition, settings: Object.keys(saved.settings).length ? saved.settings : settings };
        setForm(next);
        return next;
      },
      setDirtyCheck: (fn) => {
        dirtyRef.current = fn;
      },
      confirmLeave,
    };
  }, [form, reload, confirmLeave]);

  const base = `/content/forms/${id}`;
  const active = (href: string) => (href === '' ? pathname === base : pathname === base + href || pathname.startsWith(`${base}${href}/`));

  if (error && !form) {
    return (
      <div role="alert" className="mx-auto mt-12 max-w-md rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-center">
        <AlertCircle className="mx-auto mb-2 h-6 w-6 text-destructive" />
        <p className="font-medium">Could not load this form</p>
        <p className="mt-1 text-sm text-muted-foreground">{error}</p>
        <div className="mt-4 flex justify-center gap-2">
          <Button variant="outline" asChild>
            <Link href="/content/forms">All forms</Link>
          </Button>
          <Button onClick={() => void reload()}>Retry</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="-m-6 flex h-[calc(100vh-3.5rem)] flex-col print:h-auto">
      <div className="shrink-0 z-20 border-b bg-background/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-6 print:hidden">
        <div className="flex flex-wrap items-center gap-3 pt-3">
          <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" asChild>
            <Link href="/content/forms" aria-label="All forms" onClick={(e) => !confirmLeave() && e.preventDefault()}>
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          {form ? (
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-lg font-semibold">{form.name}</h1>
                <StatusBadge status={form.status} />
              </div>
              <p className="truncate font-mono text-xs text-muted-foreground">
                {form.key}
                {form.publishedVersion ? ` · v${form.publishedVersion} live` : ' · not published'}
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-3 w-32" />
            </div>
          )}
        </div>
        <nav aria-label="Form sections" className="-mb-px mt-2 flex gap-1 overflow-x-auto">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = active(t.href);
            return (
              <Link
                key={t.href}
                href={base + t.href}
                aria-current={isActive ? 'page' : undefined}
                onClick={(e) => {
                  if (!isActive && !confirmLeave()) e.preventDefault();
                }}
                className={cn(
                  'flex min-h-[44px] items-center gap-2 whitespace-nowrap border-b-2 px-3 text-sm font-medium transition-colors',
                  isActive ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
                {t.label}
                {t.href === '/entries' && form && form.responseCount > 0 && (
                  <span className="rounded-full bg-secondary px-1.5 text-xs tabular-nums text-secondary-foreground">{form.responseCount}</span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>
      {/* The section below fills the rest of the window and scrolls on its own, so the header never covers it */}
      <div className="min-h-0 flex-1 overflow-y-auto print:overflow-visible">
        {value ? (
          <Ctx.Provider value={value}>{children}</Ctx.Provider>
        ) : (
          <div className="space-y-4 p-6" aria-busy="true" aria-label="Loading form">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}
      </div>
      <Toaster />
    </div>
  );
}

