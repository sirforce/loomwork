'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarClock, Loader2, RotateCcw, ShieldCheck, ListChecks } from 'lucide-react';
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
import { listNightlyBackups, nightlyContents, restoreNightlyBackup, verifyNightlyBackup, type NightlyBackup, type NightlyList } from '@/lib/nightly-backups-client';
import type { ImportReport } from '@/lib/transfer-client';
import { VerificationLine } from '@/components/transfer/verification';
import { RestoreConfirmation, deletedTotal } from '@/components/transfer/restore-confirmation';
import { RestorePicker } from '@/components/transfer/restore-picker';
import { BackupPasswordSetting } from '@/components/transfer/backup-password-setting';
import { RestorePasswordField } from '@/components/transfer/backup-password';
import type { VerifyReport } from '@/lib/transfer-client';

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Nightly backups of the active environment (spec 058 §5), from the private
 * backup bucket. Shown to tenant owners and super admins only; a restore always
 * starts with a dry run.
 */
export function NightlyBackups({
  tenantId,
  environmentId,
  envName,
  tenantName = '',
  production = false,
}: {
  tenantId: string;
  environmentId: string;
  envName: string;
  /** Typed to confirm a restore of Production (spec 064 §7.1) */
  tenantName?: string;
  production?: boolean;
}) {
  const [list, setList] = useState<NightlyList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [target, setTarget] = useState<NightlyBackup | null>(null);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [restored, setRestored] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [pickFrom, setPickFrom] = useState<NightlyBackup | null>(null);
  // The password of an encrypted nightly backup, typed to restore its orders, submissions and secrets
  const [password, setPassword] = useState('');
  const [withPassword, setWithPassword] = useState(false);
  const [done, setDone] = useState<ImportReport | null>(null);
  const [verified, setVerified] = useState<Record<string, VerifyReport>>({});

  // Only the newest request may fill the list: after a switch an older answer (another environment's backups)
  // can arrive last, and Restore acts on what the list shows
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await listNightlyBackups(tenantId, environmentId);
      if (request !== latest.current) return;
      setList(next);
      setError(null);
    } catch (e) {
      if (request !== latest.current) return;
      setError(e instanceof Error ? e.message : 'Failed to load nightly backups');
    }
  }, [tenantId, environmentId]);

  useEffect(() => {
    setList(null);
    setRestored(null);
    setVerified({});
    refresh();
  }, [refresh]);

  if (list && !list.allowed) return null;

  async function verify(b: NightlyBackup) {
    setBusy(`verify-${b.date}`);
    setError(null);
    try {
      const report = await verifyNightlyBackup(tenantId, environmentId, b.date);
      setVerified((v) => ({ ...v, [b.date]: report }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not verify the backup');
    } finally {
      setBusy(null);
    }
  }

  async function previewRestore(b: NightlyBackup) {
    setConfirmed(false);
    setDone(null);
    setPassword('');
    setWithPassword(false);
    setBusy(`preview-${b.date}`);
    setError(null);
    setRestored(null);
    try {
      const report = await restoreNightlyBackup(tenantId, environmentId, b.date, { dryRun: true });
      setTarget(b);
      setPreview(report);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dry run failed');
    } finally {
      setBusy(null);
    }
  }

  async function confirmRestore() {
    if (!target) return;
    setBusy('restore');
    setError(null);
    try {
      // The password is sent only when the preview was made with it, so what was previewed is what happens
      setDone(await restoreNightlyBackup(tenantId, environmentId, target.date, withPassword && password ? { password } : {}));
      setPassword('');
      setRestored(target.date);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Restore failed');
    } finally {
      setBusy(null);
      setTarget(null);
      setPreview(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock className="h-5 w-5" /> Nightly backups
        </CardTitle>
        <CardDescription>
          Taken automatically every night at 02:30 UTC, with media, and kept off-site. Owners can restore one.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}
        {restored && (
          <div className="space-y-2 rounded-md border p-3 text-sm">
            <p>Restored the nightly backup of {restored}.</p>
            {done && <ImportReportView report={done} />}
          </div>
        )}
        <BackupPasswordSetting tenantId={tenantId} tenantName={tenantName} />
        {list === null ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : !list.configured ? (
          <p className="text-sm text-muted-foreground">Nightly backups are not configured on this server.</p>
        ) : list.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No nightly backups yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {list.items.map((b) => (
              <li key={b.key} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0">
                  <p className="font-medium">{b.date}</p>
                  <p className="text-xs text-muted-foreground">{formatBytes(b.size)} · media included</p>
                  {verified[b.date] && <VerificationLine report={verified[b.date]!} />}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => verify(b)}>
                    {busy === `verify-${b.date}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-1 h-4 w-4" />}
                    Verify
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => setPickFrom(b)}>
                    <ListChecks className="mr-1 h-4 w-4" />
                    Restore items…
                  </Button>
                  <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => previewRestore(b)}>
                    {busy === `preview-${b.date}` ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <RotateCcw className="mr-1 h-4 w-4" />}
                    Restore
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <RestorePicker
        open={pickFrom !== null}
        onClose={() => setPickFrom(null)}
        what={pickFrom ? `the nightly backup of ${pickFrom.date}` : ''}
        envName={envName}
        load={(query) => nightlyContents(tenantId, environmentId, pickFrom!.date, query)}
        restore={(items, dryRun) => restoreNightlyBackup(tenantId, environmentId, pickFrom!.date, { items, dryRun })}
      />

      <AlertDialog open={target !== null} onOpenChange={(open) => !open && (setTarget(null), setPreview(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore the nightly backup of {target?.date}?</AlertDialogTitle>
            <AlertDialogDescription>
              {envName} will be returned to how it was that night. Content created since then will be deleted. This is
              what the restore will do:
            </AlertDialogDescription>
          </AlertDialogHeader>
          {preview && (preview.encryption || withPassword) && target && (
            <div className="space-y-2">
              <RestorePasswordField hint={preview.encryption?.hint} sections={preview.encryption?.sections} value={password} onChange={(v) => { setPassword(v); setConfirmed(false); }} />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button
                variant="outline"
                size="sm"
                disabled={busy !== null || password === '' || withPassword}
                onClick={async () => {
                  setBusy(`preview-${target.date}`);
                  setError(null);
                  try {
                    setPreview(await restoreNightlyBackup(tenantId, environmentId, target.date, { dryRun: true, password }));
                    setWithPassword(true);
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Could not preview the restore');
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                Preview with the password
              </Button>
            </div>
          )}
          {preview && <ImportReportView report={preview} />}
          {preview && (
            <RestoreConfirmation envName={envName} tenantName={tenantName} production={production} deleted={deletedTotal(preview)} onReadyChange={setConfirmed} />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={busy !== null || !preview || !confirmed}
              onClick={confirmRestore}
            >
              Restore
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
