'use client';

/** Reports: KPI tiles, submissions over time, the completion funnel, workflow totals and a chart per field. */
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, BarChart3 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formsApi } from '@/lib/forms/api';
import type { FieldReport, FormReport } from '@/lib/forms/types';
import { useFormWorkspace } from '../form-workspace';
import { EmptyState, NativeSelect, humanize, relativeTime } from '../ui';
import { ColumnChart, Funnel, HBarChart, NpsBar, TimeSeriesChart } from './charts';
import { cn } from '@/lib/utils';

const RANGES = [
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 90 days' },
  { id: '365', label: 'Last 12 months' },
  { id: 'all', label: 'All time' },
];

export function rangeParams(id: string, now = new Date()): { from?: string; to?: string } {
  if (id === 'all') return {};
  const from = new Date(now);
  from.setDate(from.getDate() - Number(id) + 1);
  return { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) };
}

const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)}%`);

export function FormReports() {
  const { form } = useFormWorkspace();
  const [range, setRange] = useState('30');
  const [report, setReport] = useState<FormReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setReport(null);
    setError(null);
    try {
      setReport(await formsApi.report(form.id, rangeParams(range)));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [form.id, range]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display text-lg font-semibold">Reports</h2>
        <NativeSelect aria-label="Date range" className="ml-auto h-11 w-auto" value={range} onChange={(e) => setRange(e.target.value)}>
          {RANGES.map((r) => (
            <option key={r.id} value={r.id}>
              {r.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {error ? (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          <AlertCircle className="h-4 w-4 text-destructive" /> {error}
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : !report ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading report">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-56" />
        </div>
      ) : (
        <ReportView report={report} lastResponseAt={form.lastResponseAt} />
      )}
    </div>
  );
}

export function ReportView({ report, lastResponseAt }: { report: FormReport; lastResponseAt?: string | null }) {
  const nps = report.fields.find((f) => f.nps);
  const tiles: Array<{ label: string; value: string; hint?: string }> = [
    { label: 'Submissions', value: report.submissions.toLocaleString(), ...(lastResponseAt !== undefined && { hint: `Last ${relativeTime(lastResponseAt)}` }) },
    { label: 'Views', value: report.views.toLocaleString() },
    { label: 'Starts', value: report.starts.toLocaleString(), hint: report.views ? `${pct(report.starts / report.views)} of views` : undefined },
    { label: 'Completion rate', value: pct(report.completionRate), hint: 'Submissions per start' },
    nps?.nps ? { label: 'NPS', value: `${nps.nps.score > 0 ? '+' : ''}${Math.round(nps.nps.score)}` } : { label: 'Spam caught', value: report.spam.toLocaleString() },
  ];

  if (report.submissions === 0 && report.views === 0) {
    return <EmptyState icon={BarChart3} title="No data in this period" description="Reports fill in as people view and answer the form." />;
  }

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border bg-card p-4">
            <dt className="text-xs font-medium text-muted-foreground">{t.label}</dt>
            <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{t.value}</dd>
            {t.hint && <dd className="mt-0.5 text-xs text-muted-foreground">{t.hint}</dd>}
          </div>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Submissions over time" className="lg:col-span-2">
          <TimeSeriesChart data={report.daily.map((d) => ({ day: d.day, value: d.submissions }))} title="Submissions per day" />
        </Card>
        <Card title="Completion funnel">
          <Funnel
            title="Completion funnel"
            steps={[
              { label: 'Views', value: report.views },
              { label: 'Starts', value: report.starts },
              { label: 'Submissions', value: report.submissions },
            ]}
          />
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="By status">
          <Totals data={report.byStatus} title="Entries by status" />
        </Card>
        <Card title="By disposition">
          <Totals data={report.byDisposition} title="Entries by disposition" />
        </Card>
      </div>

      {report.fields.length > 0 && (
        <section aria-labelledby="field-reports" className="space-y-3">
          <h3 id="field-reports" className="font-display text-base font-semibold">
            Questions
          </h3>
          <div className="grid gap-4 md:grid-cols-2">
            {report.fields.map((f) => (
              <FieldReportCard key={f.key} field={f} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-lg border bg-card p-4', className)} aria-label={title}>
      <h3 className="mb-3 text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Totals({ data, title }: { data: Record<string, number>; title: string }) {
  const rows = Object.entries(data).filter(([, v]) => v > 0);
  if (!rows.length) return <p className="text-sm text-muted-foreground">Nothing yet.</p>;
  return <HBarChart title={title} data={rows.map(([k, v]) => ({ label: humanize(k), value: v }))} />;
}

export function FieldReportCard({ field: f }: { field: FieldReport }) {
  return (
    <Card title={f.label}>
      <p className="-mt-2 mb-3 text-xs text-muted-foreground">
        {f.answered.toLocaleString()} answer{f.answered === 1 ? '' : 's'}
      </p>
      {f.nps && <NpsBar {...f.nps} />}
      {f.choices && f.choices.length > 0 && <HBarChart title={`Answers to ${f.label}`} data={f.choices.map((c) => ({ label: c.label, value: c.count }))} />}
      {f.numeric && (
        <div className={cn('space-y-3', f.nps && 'mt-4')}>
          <dl className="grid grid-cols-4 gap-2 text-center">
            {(
              [
                ['Average', f.numeric.average],
                ['Median', f.numeric.median],
                ['Min', f.numeric.min],
                ['Max', f.numeric.max],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="rounded-md bg-muted px-2 py-1.5">
                <dt className="text-[11px] text-muted-foreground">{k}</dt>
                <dd className="font-semibold tabular-nums">{v === null ? '—' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 })}</dd>
              </div>
            ))}
          </dl>
          {f.numeric.distribution.length > 0 && (
            <ColumnChart
              title={`Distribution of ${f.label}`}
              data={f.numeric.distribution.map((d) => ({ label: String(d.value), value: d.count }))}
              {...(f.type === 'nps' && {
                tone: (d: { label: string }) => (Number(d.label) <= 6 ? 'fill-red-500 dark:fill-red-400' : Number(d.label) <= 8 ? 'fill-muted-foreground/40' : 'fill-green-600 dark:fill-green-400'),
              })}
            />
          )}
        </div>
      )}
      {f.recent && f.recent.length > 0 && (
        <ul className="space-y-2" aria-label={`Recent answers to ${f.label}`}>
          {f.recent.slice(0, 5).map((r, i) => (
            <li key={i} className="rounded-md bg-muted px-3 py-2 text-sm">
              <p className="line-clamp-3 whitespace-pre-wrap">{r.value}</p>
              {r.at && <p className="mt-0.5 text-xs text-muted-foreground">{relativeTime(r.at)}</p>}
            </li>
          ))}
        </ul>
      )}
      {!f.nps && !f.choices?.length && !f.numeric && !f.recent?.length && <p className="text-sm text-muted-foreground">No answers yet.</p>}
    </Card>
  );
}
