'use client';

/** Published versions with a field-level diff against the draft, and restore to draft. */
import { useEffect, useMemo, useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import type { FormDefinition } from '@loomwork-cms/forms';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { formsApi } from '@/lib/forms/api';
import { diffDefinitions, type ItemDiff } from '@/lib/forms/diff';
import type { FormVersion } from '@/lib/forms/types';
import { EmptyState, formatDate } from '../ui';
import { cn } from '@/lib/utils';

const CHANGE_STYLE: Record<ItemDiff['change'], string> = {
  added: 'bg-green-500/15 text-green-700 dark:text-green-300',
  removed: 'bg-destructive/10 text-destructive',
  changed: 'bg-amber-500/15 text-amber-800 dark:text-amber-200',
  moved: 'bg-secondary text-secondary-foreground',
};

export function VersionHistory({
  open,
  onOpenChange,
  formId,
  draft,
  onRestore,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  formId: string;
  draft: FormDefinition;
  onRestore: (def: FormDefinition, version: number) => void;
}) {
  const [versions, setVersions] = useState<FormVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setVersions(null);
    setError(null);
    formsApi
      .versions(formId)
      .then((v) => {
        const sorted = [...v].sort((a, b) => b.version - a.version);
        setVersions(sorted);
        setSelected(sorted[0]?.version ?? null);
      })
      .catch((e) => setError((e as Error).message));
  }, [open, formId]);

  const version = versions?.find((v) => v.version === selected);
  const diff = useMemo(() => (version ? diffDefinitions(version.definition, draft) : []), [version, draft]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle>Version history</DialogTitle>
          <DialogDescription>Each publish is a version. Compare one with the current draft, or restore it to the draft.</DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="p-6 text-sm text-destructive">
            {error}
          </p>
        ) : versions === null ? (
          <div className="space-y-2 p-6">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : versions.length === 0 ? (
          <div className="p-6">
            <EmptyState icon={History} title="Not published yet" description="Publish the form to create its first version." />
          </div>
        ) : (
          <div className="grid max-h-[65vh] grid-cols-1 sm:grid-cols-[200px_1fr]">
            <ul className="overflow-y-auto border-b p-2 sm:border-b-0 sm:border-r" aria-label="Versions">
              {versions.map((v) => (
                <li key={v.version}>
                  <button
                    type="button"
                    aria-pressed={selected === v.version}
                    onClick={() => setSelected(v.version)}
                    className={cn('flex min-h-[44px] w-full flex-col items-start rounded-md px-3 py-2 text-left text-sm hover:bg-accent', selected === v.version && 'bg-accent text-accent-foreground')}
                  >
                    <span className="font-medium">Version {v.version}</span>
                    <span className="text-xs text-muted-foreground">{formatDate(v.publishedAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="overflow-y-auto p-4">
              {version && (
                <>
                  <div className="mb-3 flex items-center gap-2">
                    <h3 className="flex-1 text-sm font-semibold">
                      Version {version.version} → current draft · {diff.length} change{diff.length === 1 ? '' : 's'}
                    </h3>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-10"
                      onClick={() => {
                        onRestore(version.definition, version.version);
                        onOpenChange(false);
                      }}
                    >
                      <RotateCcw className="mr-1 h-4 w-4" /> Restore to draft
                    </Button>
                  </div>
                  {diff.length === 0 ? (
                    <p className="text-sm text-muted-foreground">The draft matches this version.</p>
                  ) : (
                    <ul className="space-y-2" aria-label="Changes">
                      {diff.map((d) => (
                        <li key={`${d.kind}-${d.id}`} className="rounded-md border p-3">
                          <div className="flex flex-wrap items-center gap-2 text-sm">
                            <span className={cn('rounded px-1.5 py-0.5 text-xs font-medium', CHANGE_STYLE[d.change])}>{d.change}</span>
                            <span className="text-xs uppercase tracking-wide text-muted-foreground">{d.kind}</span>
                            <span className="font-medium">{d.label}</span>
                            <code className="text-xs text-muted-foreground">{d.id}</code>
                          </div>
                          {d.props.length > 0 && (
                            <table className="mt-2 w-full table-fixed text-xs">
                              <thead className="sr-only">
                                <tr>
                                  <th>Property</th>
                                  <th>Before</th>
                                  <th>After</th>
                                </tr>
                              </thead>
                              <tbody>
                                {d.props.map((p) => (
                                  <tr key={p.prop} className="align-top">
                                    <td className="w-28 py-1 pr-2 font-mono text-muted-foreground">{p.prop}</td>
                                    <td className="break-words py-1 pr-2 text-destructive line-through decoration-destructive/40">{p.before}</td>
                                    <td className="break-words py-1 text-green-700 dark:text-green-300">{p.after}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
