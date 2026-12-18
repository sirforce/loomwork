'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Archive, Download, ListChecks, Loader2, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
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
import { NightlyBackups } from '@/components/transfer/nightly-backups';
import { DamageNotice, VerificationLine } from '@/components/transfer/verification';
import { RestoreConfirmation, deletedTotal } from '@/components/transfer/restore-confirmation';
import { RestorePicker } from '@/components/transfer/restore-picker';
import { CrossEnvironmentChoices, hasChoices } from '@/components/transfer/cross-environment-choices';
import { BackupLevelFields, RestorePasswordField, emptySecret, passwordProblem, type BackupSecret } from '@/components/transfer/backup-password';
import {
  backupDownloadUrl,
  createBackup,
  deleteBackup,
  downloadPackage,
  exportContent,
  listBackups,
  previewImport,
  restoreBackup,
  runImport,
  type BackupSummary,
  type ImportMode,
  type ImportReport,
  type LoomworkPackage,
  PackageDamagedError,
  verifyBackup,
  verifyPackageFile,
  type VerifyReport,
  backupContents,
  type CrossEnvironmentOptions,
  type OptIn,
} from '@/lib/transfer-client';
import { useTenant } from '@/lib/tenant-context';

const EXPORT_KINDS = [
  ['pages', 'Pages'],
  ['posts', 'Blog posts'],
  ['collection_items', 'Collection items'],
  ['media', 'Media'],
  ['page_types', 'Page types'],
  ['collections', 'Collections'],
  ['authors', 'Authors'],
  ['categories', 'Categories'],
  ['tags', 'Tags'],
  ['redirects', 'Redirects'],
] as const;

const MODES: Array<{ value: ImportMode; label: string; help: string }> = [
  { value: 'merge', label: 'Merge', help: 'Create what is missing and update what exists' },
  { value: 'skip_existing', label: 'Add only', help: 'Create what is missing; leave existing content alone' },
  { value: 'replace', label: 'Replace', help: "Delete this environment's content of the kinds in the package, then import" },
];

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function countsLine(c: Record<string, number>) {
  return [
    c.pages && `${c.pages} pages`,
    c.posts && `${c.posts} posts`,
    c.collection_items && `${c.collection_items} items`,
    c.media && `${c.media} media`,
  ]
    .filter(Boolean)
    .join(' · ') || 'Empty';
}

const HOLDS_LABELS: Record<string, string> = {
  content: 'content', media: 'media files', history: 'version history', schedules: 'schedules', settings: 'settings', integrations: 'webhooks and payment provider settings',
  personal: 'orders and form submissions', secrets: 'signing secrets and provider keys',
};
const holdsLine = (holds: string[]) => holds.map((h) => HOLDS_LABELS[h] ?? h).join(', ');

export default function BackupsPage() {
  const { currentTenant, currentEnvironment } = useTenant();
  const envName = currentEnvironment?.name ?? 'this environment';

  const [backups, setBackups] = useState<BackupSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Create backup
  const [label, setLabel] = useState('');
  const [withMedia, setWithMedia] = useState(true);
  // What the backup holds, and the password for its encrypted parts. Kept only until the backup is made.
  const [secret, setSecret] = useState<BackupSecret>(emptySecret);
  // The password typed to restore an encrypted backup or package. Cleared when the dialog closes.
  const [restorePassword, setRestorePassword] = useState('');

  // Restore
  const [restoreTarget, setRestoreTarget] = useState<BackupSummary | null>(null);
  const [restorePreview, setRestorePreview] = useState<ImportReport | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackupSummary | null>(null);

  // Export
  const [exportKinds, setExportKinds] = useState<string[]>([]);
  const [exportMedia, setExportMedia] = useState(true);

  // Import
  const fileInput = useRef<HTMLInputElement>(null);
  const [importPkg, setImportPkg] = useState<LoomworkPackage | null>(null);
  const [importName, setImportName] = useState('');
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [importReport, setImportReport] = useState<ImportReport | null>(null);

  // Checksums (spec 064): what each check found, and a damaged package waiting for a decision
  const [verified, setVerified] = useState<Record<string, VerifyReport>>({});
  const [importCheck, setImportCheck] = useState<VerifyReport | null>(null);
  const [damage, setDamage] = useState<{ where: 'import' | 'restore'; report: VerifyReport } | null>(null);
  const [skipDamaged, setSkipDamaged] = useState(false);
  // Replace restores need the environment's name typed (spec 064 §7.1)
  const [confirmed, setConfirmed] = useState(false);
  const [restoreDone, setRestoreDone] = useState<ImportReport | null>(null);
  // Granular restore (spec 064 §7.5): the backup being browsed
  const [pickFrom, setPickFrom] = useState<BackupSummary | null>(null);
  // Spec 064 §7.3: a package from another environment of this tenant. What the last preview offered, and what is ticked.
  const [crossOptions, setCrossOptions] = useState<CrossEnvironmentOptions | null>(null);
  const [optIn, setOptIn] = useState<OptIn>({});
  const chosen = hasChoices(optIn) ? optIn : undefined;
  const tenantName = currentTenant?.name ?? '';
  const production = currentEnvironment?.type === 'PRODUCTION';

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setBackups(await listBackups());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load backups');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh, currentEnvironment?.id]);

  async function guard(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      // A damaged package is not an error to dismiss: it is shown with what is damaged and a choice
      if (e instanceof PackageDamagedError) setDamage({ where: key.includes('restore') || key.startsWith('preview-') ? 'restore' : 'import', report: e.verification });
      else setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Backups &amp; transfer</h1>
        <p className="text-muted-foreground">
          Back up, restore, export and import the content of <strong>{envName}</strong>. Exports from any environment
          (or any Loomwork installation) can be imported here.
        </p>
      </div>

      {error && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}

      {/* ------------------------------------------------------------ Backups */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Archive className="h-5 w-5" /> Backups
          </CardTitle>
          <CardDescription>Snapshots of everything in this environment, stored with it.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1 space-y-1">
              <Label htmlFor="backup-label">Label (optional)</Label>
              <Input id="backup-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Before the spring launch" maxLength={200} />
            </div>
            <label className="flex h-11 items-center gap-2 text-sm">
              <Checkbox checked={withMedia} onCheckedChange={(v) => setWithMedia(v === true)} />
              Include media files
            </label>
            <Button
              disabled={busy !== null || passwordProblem(secret) !== null}
              onClick={() =>
                guard('create', async () => {
                  await createBackup({ ...(label && { label }), includeMedia: withMedia, level: secret.level, password: secret.password, hint: secret.hint.trim() });
                  setLabel('');
                  // The password is not kept once the backup is made
                  setSecret(emptySecret);
                  await refresh();
                })
              }
            >
              {busy === 'create' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Archive className="mr-2 h-4 w-4" />}
              Create backup
            </Button>
          </div>
          <BackupLevelFields value={secret} onChange={setSecret} />

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : backups.length === 0 ? (
            <p className="text-sm text-muted-foreground">No backups yet.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {backups.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="font-medium">{b.label || new Date(b.created_at).toLocaleString()}</p>
                    <p className="text-xs text-muted-foreground">
                      {b.label && `${new Date(b.created_at).toLocaleString()} · `}
                      {countsLine(b.counts)} · {formatBytes(b.size)}
                      {b.includes_media ? ' · media included' : ''}
                    </p>
                    <p className="text-xs text-muted-foreground" data-testid="backup-holds">
                      {b.kind === 'safety' && b.expires_at && (
                        <span className="mr-1 rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
                          Safety backup · kept until {new Date(b.expires_at).toLocaleDateString()}
                        </span>
                      )}
                      {b.holds?.length
                        ? `Holds: ${holdsLine(b.holds)}.${b.encrypted ? ` Personal data and secrets are encrypted${b.hint ? `; password hint: ${b.hint}` : ''}.` : ' No personal data or secrets.'}`
                        : 'Made before version history, settings and integrations were backed up: content only.'}
                    </p>
                    {verified[b.id] && <VerificationLine report={verified[b.id]!} />}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" asChild>
                      <a href={backupDownloadUrl(b.id)} download>
                        <Download className="mr-1 h-4 w-4" /> Download
                      </a>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => guard(`verify-${b.id}`, async () => setVerified({ ...verified, [b.id]: await verifyBackup(b.id) }))}
                    >
                      {busy === `verify-${b.id}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-1 h-4 w-4" />} Verify
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() =>
                        guard(`preview-${b.id}`, async () => {
                          setDamage(null);
                          setSkipDamaged(false);
                          setConfirmed(false);
                          setRestoreDone(null);
                          setRestorePassword('');
                          setRestoreTarget(b);
                          setRestorePreview(await restoreBackup(b.id, { dryRun: true }));
                        })
                      }
                    >
                      <RotateCcw className="mr-1 h-4 w-4" /> Restore
                    </Button>
                    <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => setPickFrom(b)}>
                      <ListChecks className="mr-1 h-4 w-4" /> Restore items…
                    </Button>
                    <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleteTarget(b)}>
                      <Trash2 className="h-4 w-4" />
                      <span className="sr-only">Delete backup</span>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* ------------------------------------------------- Nightly backups (spec 058 §5) */}
      {currentTenant && currentEnvironment && (
        <NightlyBackups tenantId={currentTenant.id} environmentId={currentEnvironment.id} envName={envName} tenantName={tenantName} production={production} />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* ------------------------------------------------------------ Export */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Download className="h-5 w-5" /> Export
            </CardTitle>
            <CardDescription>Download content as a package. Leave everything unticked to export it all.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {EXPORT_KINDS.map(([kind, name]) => (
                <label key={kind} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={exportKinds.includes(kind)}
                    onCheckedChange={(v) =>
                      setExportKinds((ks) => (v === true ? [...ks, kind] : ks.filter((k) => k !== kind)))
                    }
                  />
                  {name}
                </label>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={exportMedia} onCheckedChange={(v) => setExportMedia(v === true)} />
              Include media files (needed to import into another installation)
            </label>
            <Button
              disabled={busy !== null}
              onClick={() =>
                guard('export', async () => {
                  downloadPackage(
                    await exportContent({
                      ...(exportKinds.length && { items: exportKinds }),
                      includeMedia: exportMedia ? 'inline' : 'reference',
                    })
                  );
                })
              }
            >
              {busy === 'export' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              {exportKinds.length ? 'Export selection' : 'Export everything'}
            </Button>
            <p className="text-xs text-muted-foreground">
              Single pages, posts and collection items can be exported from their editors.
            </p>
          </CardContent>
        </Card>

        {/* ------------------------------------------------------------ Import */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="h-5 w-5" /> Import
            </CardTitle>
            <CardDescription>Import a package: a backup, an export, a single item or a sample content pack.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setImportReport(null);
                setError(null);
                setImportCheck(null);
                setCrossOptions(null);
                setOptIn({});
                setRestorePassword('');
                setDamage(null);
                setSkipDamaged(false);
                try {
                  const pkg = JSON.parse(await file.text());
                  setImportPkg(pkg);
                  setImportName(file.name);
                  // Check it straight away: a damaged file is known before anything else is decided
                  verifyPackageFile(pkg).then(setImportCheck).catch(() => setImportCheck(null));
                } catch {
                  setImportPkg(null);
                  setError(`${file.name} is not valid JSON`);
                }
                e.target.value = '';
              }}
            />
            <Button variant="outline" onClick={() => fileInput.current?.click()}>
              <Upload className="mr-2 h-4 w-4" /> {importPkg ? 'Choose another file' : 'Choose package file'}
            </Button>
            {importPkg && (
              <>
                <p className="text-sm">
                  <strong>{importName}</strong>
                  {importPkg.source?.name && <span className="text-muted-foreground"> · from {importPkg.source.name}</span>}
                </p>
                {importCheck && (importCheck.ok || !importCheck.verifiable) && <VerificationLine report={importCheck} />}
                {(damage?.where === 'import' || (importCheck && !importCheck.ok)) && (
                  <DamageNotice
                    report={damage?.where === 'import' ? damage.report : importCheck!}
                    skip={skipDamaged}
                    onSkipChange={(v) => { setSkipDamaged(v); setImportReport(null); }}
                    action="import"
                  />
                )}
                <RadioGroup value={importMode} onValueChange={(v) => { setImportMode(v as ImportMode); setImportReport(null); setConfirmed(false); setCrossOptions(null); setOptIn({}); }}>
                  {MODES.map((m) => (
                    <label key={m.value} className="flex items-start gap-2 text-sm">
                      <RadioGroupItem value={m.value} className="mt-0.5" />
                      <span>
                        <span className="font-medium">{m.label}</span>
                        <span className="block text-xs text-muted-foreground">{m.help}</span>
                      </span>
                    </label>
                  ))}
                </RadioGroup>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() =>
                      guard('preview', async () => {
                        const report = await previewImport(importPkg, importMode, skipDamaged, restorePassword, chosen);
                        setImportReport(report);
                        setCrossOptions(report.options ?? null);
                      })
                    }
                  >
                    {busy === 'preview' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Preview
                  </Button>
                  <Button
                    disabled={busy !== null || !importReport?.dry_run || (importMode === 'replace' && !confirmed)}
                    variant={importMode === 'replace' ? 'destructive' : 'default'}
                    onClick={() =>
                      guard('import', async () => {
                        setImportReport(await runImport(importPkg, importMode, skipDamaged, restorePassword, chosen));
                        setCrossOptions(null);
                        setOptIn({});
                        setRestorePassword('');
                        await refresh();
                      })
                    }
                  >
                    {busy === 'import' && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Import into {envName}
                  </Button>
                </div>
                {importPkg.manifest?.encryption && (
                  <RestorePasswordField hint={importPkg.manifest.encryption.hint} sections={importPkg.manifest.encryption.sections} value={restorePassword} onChange={(v) => { setRestorePassword(v); setImportReport(null); setConfirmed(false); }} />
                )}
                {crossOptions && importMode === 'replace' && (
                  <div className="space-y-2">
                    <CrossEnvironmentChoices
                      options={crossOptions}
                      value={optIn}
                      sourceName={importPkg.source?.name ?? 'another environment'}
                      envName={envName}
                      onChange={(next) => {
                        setOptIn(next);
                        // What was previewed is no longer what would happen: preview again before importing
                        setImportReport(null);
                        setConfirmed(false);
                      }}
                    />
                    {!importReport && <p className="text-sm text-muted-foreground" data-testid="choices-stale">Your choices changed. Preview again to see what will happen.</p>}
                  </div>
                )}
                {importMode === 'replace' && importReport?.dry_run && (
                  <RestoreConfirmation envName={envName} tenantName={tenantName} production={production} deleted={deletedTotal(importReport)} onReadyChange={setConfirmed} />
                )}
                {importReport && <ImportReportView report={importReport} />}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {restoreDone && (
        <Card data-testid="restore-result">
          <CardHeader>
            <CardTitle>Restore finished</CardTitle>
          </CardHeader>
          <CardContent>
            <ImportReportView report={restoreDone} />
          </CardContent>
        </Card>
      )}

      {/* ------------------------------------------------------------ Dialogs */}
      <RestorePicker
        open={pickFrom !== null}
        onClose={() => setPickFrom(null)}
        what={pickFrom ? pickFrom.label || `the backup of ${new Date(pickFrom.created_at).toLocaleString()}` : ''}
        envName={envName}
        load={(query) => backupContents(pickFrom!.id, query)}
        restore={(items, dryRun) => restoreBackup(pickFrom!.id, { items, dryRun })}
      />

      <AlertDialog open={restoreTarget !== null} onOpenChange={(open) => !open && (setRestoreTarget(null), setRestorePreview(null), setRestorePassword(''))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore this backup?</AlertDialogTitle>
            <AlertDialogDescription>
              {envName} will be returned to how it was at {restoreTarget && new Date(restoreTarget.created_at).toLocaleString()}.
              Content created since then will be deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {restorePreview?.verification && <VerificationLine report={restorePreview.verification} />}
          {damage?.where === 'restore' && (
            <DamageNotice
              report={damage.report}
              skip={skipDamaged}
              onSkipChange={(v) => {
                setSkipDamaged(v);
                // The preview has to be made again for what will really be restored
                if (v && restoreTarget) guard(`preview-${restoreTarget.id}`, async () => setRestorePreview(await restoreBackup(restoreTarget.id, { dryRun: true, allowDamaged: true })));
                else setRestorePreview(null);
              }}
              action="restore"
            />
          )}
          {restoreTarget?.encrypted && (
            <div className="space-y-2">
              <RestorePasswordField hint={restoreTarget.hint} sections={restoreTarget.holds?.filter((h) => h === 'personal' || h === 'secrets')} value={restorePassword} onChange={(v) => { setRestorePassword(v); setConfirmed(false); }} />
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null || restorePassword === '' || !!restorePreview && !restorePreview.encryption}
                onClick={() => guard(`preview-${restoreTarget.id}`, async () => setRestorePreview(await restoreBackup(restoreTarget.id, { dryRun: true, allowDamaged: skipDamaged, password: restorePassword })))}
              >
                Preview with the password
              </Button>
            </div>
          )}
          {error && restoreTarget && (
            <p role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-2 text-sm text-destructive" data-testid="restore-error">
              {error}
            </p>
          )}
          {restorePreview && <ImportReportView report={restorePreview} />}
          {restorePreview && (
            <RestoreConfirmation envName={envName} tenantName={tenantName} production={production} deleted={deletedTotal(restorePreview)} onReadyChange={setConfirmed} />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={!restorePreview || !confirmed}
              onClick={() =>
                restoreTarget &&
                guard('restore', async () => {
                  // The password is sent only when the preview was made with it, so what was previewed is what happens
                  setRestoreDone(await restoreBackup(restoreTarget.id, { allowDamaged: skipDamaged, ...(restorePreview && !restorePreview.encryption && restorePassword && { password: restorePassword }) }));
                  setRestorePassword('');
                  await refresh();
                  setRestoreTarget(null);
                  setRestorePreview(null);
                })
              }
            >
              Restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteTarget !== null} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this backup?</AlertDialogTitle>
            <AlertDialogDescription>
              The backup is removed permanently. Your current content is not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() =>
                deleteTarget &&
                guard('delete', async () => {
                  await deleteBackup(deleteTarget.id);
                  setDeleteTarget(null);
                  await refresh();
                })
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
