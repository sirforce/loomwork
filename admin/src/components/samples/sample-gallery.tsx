'use client';

import { useEffect, useState } from 'react';
import { Download, Loader2, PackageOpen } from 'lucide-react';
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
} from '@/components/ui/alert-dialog';
import { ImportReportView } from '@/components/transfer/import-report';
import { importSampleInto, listSamples, type PublicSample } from '@/lib/samples/client';
import type { ImportReport } from '@/lib/transfer-client';

type Mode = 'merge' | 'replace';

export interface GalleryEnvironment {
  id: string;
  name: string;
  type?: string;
}

const MODES: Array<{ value: Mode; label: string; help: string }> = [
  { value: 'merge', label: 'Merge', help: 'Create what is missing and update what exists, matched by slug or key' },
  { value: 'replace', label: 'Replace', help: "Delete the environment's content of the kinds in the sample, then import" },
];

const COUNT_LABELS: Array<[string, string]> = [
  ['pages', 'pages'],
  ['posts', 'posts'],
  ['items', 'items'],
  ['media', 'media'],
  ['forms', 'forms'],
];

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function countsLine(counts: Record<string, number>): string {
  return COUNT_LABELS.filter(([k]) => counts[k])
    .map(([k, label]) => `${counts[k]} ${label}`)
    .join(' · ');
}

/**
 * Settings → Sample content (spec 058 §4): pick a sample and a target environment, run a dry run, then import with
 * merge or replace. The server checks roles; this only shows what it is told.
 */
export function SampleGallery({
  tenantId,
  environments,
  defaultEnvironmentId,
}: {
  tenantId: string;
  environments: GalleryEnvironment[];
  defaultEnvironmentId?: string | null;
}) {
  const [samples, setSamples] = useState<PublicSample[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PublicSample | null>(null);
  const [environmentId, setEnvironmentId] = useState<string>(defaultEnvironmentId ?? environments[0]?.id ?? '');
  const [mode, setMode] = useState<Mode>('merge');
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<'dry' | 'import' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);

  useEffect(() => {
    let live = true;
    listSamples()
      .then((g) => live && setSamples(g.samples))
      .catch((e: Error) => live && setLoadError(e.message));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!environmentId && environments[0]) setEnvironmentId(defaultEnvironmentId ?? environments[0].id);
  }, [environments, defaultEnvironmentId, environmentId]);

  const reset = () => {
    setReport(null);
    setError(null);
  };
  const envName = environments.find((e) => e.id === environmentId)?.name ?? 'environment';
  const canImport = busy === null && !!report?.dry_run && !!selected && !!environmentId;

  async function run(dryRun: boolean) {
    if (!selected || !environmentId) return;
    setBusy(dryRun ? 'dry' : 'import');
    setError(null);
    try {
      setReport(await importSampleInto(tenantId, environmentId, { set: selected.set, mode, dryRun }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      if (dryRun) setReport(null);
    } finally {
      setBusy(null);
    }
  }

  if (loadError) {
    return (
      <Card>
        <CardContent className="py-6 text-sm text-muted-foreground" role="alert">
          {loadError}
        </CardContent>
      </Card>
    );
  }
  if (!samples) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the sample gallery…
      </p>
    );
  }
  if (samples.length === 0) {
    return <p className="text-sm text-muted-foreground">The sample gallery is empty.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {samples.map((s) => (
          <Card key={s.set} className={selected?.set === s.set ? 'ring-2 ring-primary' : undefined}>
            {s.preview_image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={s.preview_image}
                alt={`${s.name} preview`}
                className="aspect-[1200/630] w-full rounded-t-lg border-b object-cover"
                loading="lazy"
              />
            ) : (
              <div className="flex aspect-[1200/630] w-full items-center justify-center rounded-t-lg border-b bg-muted text-muted-foreground">
                <PackageOpen className="h-8 w-8" aria-hidden />
              </div>
            )}
            <CardHeader className="space-y-1">
              <CardTitle className="text-base">{s.name}</CardTitle>
              <CardDescription>{s.description}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="space-y-1 text-muted-foreground">
                {s.starter && (
                  <p>
                    Starter: <span className="font-medium text-foreground">{s.starter}</span>
                  </p>
                )}
                {countsLine(s.counts) && <p>{countsLine(s.counts)}</p>}
                <p>{formatBytes(s.size)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  className="h-11"
                  variant={selected?.set === s.set ? 'default' : 'outline'}
                  aria-label={`Use ${s.name}`}
                  aria-pressed={selected?.set === s.set}
                  onClick={() => {
                    setSelected(s);
                    reset();
                  }}
                >
                  Use this sample
                </Button>
                {s.download_url && (
                  <Button asChild variant="ghost" className="h-11">
                    <a href={s.download_url} download aria-label={`Download ${s.name}`}>
                      <Download className="mr-2 h-4 w-4" aria-hidden /> Download
                    </a>
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {selected && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Load {selected.name}</CardTitle>
            <CardDescription>
              Run a dry run first: it reports what would change and writes nothing. Then import.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="sample-target-environment" className="text-sm font-medium">
                Target environment
              </label>
              <select
                id="sample-target-environment"
                className="flex h-11 w-full max-w-sm rounded-md border border-input bg-background px-3 text-sm"
                value={environmentId}
                onChange={(e) => {
                  setEnvironmentId(e.target.value);
                  reset();
                }}
              >
                {environments.map((env) => (
                  <option key={env.id} value={env.id}>
                    {env.name}
                  </option>
                ))}
              </select>
            </div>

            <fieldset className="space-y-1">
              <legend className="text-sm font-medium">Mode</legend>
              {MODES.map((m) => (
                <label key={m.value} className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-sm">
                  <input
                    type="radio"
                    name="sample-import-mode"
                    value={m.value}
                    checked={mode === m.value}
                    onChange={() => {
                      setMode(m.value);
                      reset();
                    }}
                    className="mt-1 h-4 w-4"
                  />
                  <span>
                    <span className="font-medium">{m.label}</span>
                    <span className="block text-xs text-muted-foreground">{m.help}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="flex flex-wrap gap-2">
              <Button className="h-11" variant="outline" disabled={busy !== null || !environmentId} onClick={() => run(true)}>
                {busy === 'dry' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Dry run
              </Button>
              <Button
                className="h-11"
                variant={mode === 'replace' ? 'destructive' : 'default'}
                disabled={!canImport}
                onClick={() => (mode === 'replace' ? setConfirmReplace(true) : run(false))}
              >
                {busy === 'import' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Import into {envName}
              </Button>
            </div>

            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            {report && <ImportReportView report={report} />}
          </CardContent>
        </Card>
      )}

      <AlertDialog open={confirmReplace} onOpenChange={setConfirmReplace}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Replace content in {envName}?</AlertDialogTitle>
            <AlertDialogDescription>
              The content of {envName} of the kinds in {selected?.name ?? 'the sample'} will be deleted, then the sample
              imported. This can&apos;t be undone; take a backup first if you might need it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                setConfirmReplace(false);
                void run(false);
              }}
            >
              Replace content
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
