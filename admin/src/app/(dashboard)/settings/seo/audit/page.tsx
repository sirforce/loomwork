'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, Info, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { editorHref, seoApi, type AuditFinding, type AuditReport, type Severity } from '@/lib/seo';
import { useTenant } from '@/lib/tenant-context';

const GROUPS: Array<{ severity: Severity; title: string; icon: React.ReactNode }> = [
  { severity: 'error', title: 'Errors', icon: <XCircle className="h-5 w-5 text-destructive" aria-hidden /> },
  { severity: 'warning', title: 'Warnings', icon: <AlertTriangle className="h-5 w-5 text-amber-700 dark:text-amber-400" aria-hidden /> },
  { severity: 'info', title: 'Suggestions', icon: <Info className="h-5 w-5 text-muted-foreground" aria-hidden /> },
];

const KIND_LABEL = { page: 'Page', post: 'Post', collection_item: 'Item' } as const;

function FindingRow({ finding }: { finding: AuditFinding }) {
  const item = finding.item;
  const href = item ? editorHref(item) : null;
  return (
    <li className="flex flex-wrap items-start justify-between gap-3 p-3">
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm">{finding.message}</p>
        {item ? (
          <p className="text-xs text-muted-foreground">
            {KIND_LABEL[item.kind]} · {item.title}
            {item.locale && ` · ${item.locale}`}
            {item.url && <span className="block truncate font-mono">{item.url}</span>}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Site settings</p>
        )}
      </div>
      {href ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={href}>Edit</Link>
        </Button>
      ) : !item ? (
        <Button variant="outline" size="sm" asChild>
          <Link href="/settings/seo">Settings</Link>
        </Button>
      ) : null}
    </li>
  );
}

export default function SeoAuditPage() {
  const { currentEnvironment } = useTenant();
  const [report, setReport] = useState<AuditReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    try {
      setReport(await seoApi.audit(currentEnvironment?.type));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to run the audit');
    } finally {
      setLoading(false);
    }
  }, [currentEnvironment?.type]);

  useEffect(() => {
    run();
  }, [run, currentEnvironment?.id]);

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild>
        <Link href="/settings/seo">
          <ArrowLeft className="mr-2 h-4 w-4" /> SEO settings
        </Link>
      </Button>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">SEO audit</h1>
          <p className="text-muted-foreground">
            Titles, descriptions, images, links and indexing across <strong>{currentEnvironment?.name ?? 'this environment'}</strong>.
          </p>
        </div>
        <Button variant="outline" onClick={run} disabled={loading}>
          {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Run again
        </Button>
      </div>

      {error && <p className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">{error}</p>}

      {report && (
        <>
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="outline">{report.checked} items checked</Badge>
            <Badge variant={report.summary.error ? 'destructive' : 'outline'}>{report.summary.error} errors</Badge>
            <Badge variant="outline">{report.summary.warning} warnings</Badge>
            <Badge variant="outline">{report.summary.info} suggestions</Badge>
          </div>
          {report.findings.length === 0 && <p className="text-sm text-muted-foreground">No findings. Nice work.</p>}
          {GROUPS.map((group) => {
            const findings = report.findings.filter((f) => f.severity === group.severity);
            if (!findings.length) return null;
            return (
              <Card key={group.severity}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    {group.icon} {group.title} ({findings.length})
                  </CardTitle>
                  <CardDescription>{group.severity === 'info' ? 'Worth a look when you have time.' : 'Fix these to improve how the site shows in search and when shared.'}</CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="divide-y rounded-md border">
                    {findings.map((f, i) => (
                      <FindingRow key={`${f.code}-${i}`} finding={f} />
                    ))}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </>
      )}
    </div>
  );
}
