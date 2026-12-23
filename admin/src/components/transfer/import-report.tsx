import type { ImportReport } from '@/lib/transfer-client';

const KIND_LABELS: Record<string, string> = {
  components: 'Components',
  page_types: 'Page types',
  collections: 'Collections',
  authors: 'Authors',
  categories: 'Categories',
  tags: 'Tags',
  pages: 'Pages',
  posts: 'Posts',
  collection_items: 'Collection items',
  media: 'Media',
  redirects: 'Redirects',
  forms: 'Forms',
};

const SECTION_LABELS: Record<string, string> = {
  history: 'Version history',
  schedules: 'Schedules',
  settings: 'Settings',
  integrations: 'Webhooks and payment providers',
  personal: 'Orders and form submissions',
  secrets: 'Signing secrets and provider keys',
};

/** What an import or restore did, or (dry run) would do, per kind of content. */
export function ImportReportView({ report: sent }: { report: ImportReport }) {
  const { components: c } = sent;
  const report = c ? { ...sent, created: { ...sent.created, components: c.created }, updated: { ...sent.updated, components: c.updated }, skipped: { ...sent.skipped, components: c.skipped } } : sent;
  const rows = Object.keys(KIND_LABELS).filter(
    (k) => (report.created[k] ?? 0) + (report.updated[k] ?? 0) + (report.skipped[k] ?? 0) + (report.deleted[k] ?? 0) > 0
  );
  const cell = (n: number | undefined) => (n ? n : <span className="text-muted-foreground">–</span>);

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        {report.dry_run ? 'Preview: nothing has been changed yet.' : 'Done.'} Mode: <strong>{report.mode.replace('_', ' ')}</strong>
        {(report.relation === 'other' || report.relation === 'tenant') && (report.sections?.length ?? 0) > 0 && (
          <span data-testid="relation"> · This package comes from another environment, so nothing that belongs to that environment alone is carried over{report.opted?.length ? `, except the ${report.opted.length} ${report.opted.length === 1 ? 'thing' : 'things'} you chose` : ''}.</span>
        )}
      </p>
      {report.safety_backup && (
        <p data-testid="safety-backup">
          Before the restore this environment was backed up as <strong>{report.safety_backup.label}</strong>. Restore that backup to
          reverse this. It is kept until {new Date(report.safety_backup.expires_at).toLocaleDateString()}.
        </p>
      )}
      {rows.length === 0 ? (
        <p>Nothing to change.</p>
      ) : (
        <table className="w-full">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">Content</th>
              <th className="py-1 text-right font-medium">Created</th>
              <th className="py-1 text-right font-medium">Updated</th>
              <th className="py-1 text-right font-medium">Skipped</th>
              <th className="py-1 text-right font-medium">Deleted</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((k) => (
              <tr key={k}>
                <td className="py-1">{KIND_LABELS[k]}</td>
                <td className="py-1 text-right">{cell(report.created[k])}</td>
                <td className="py-1 text-right">{cell(report.updated[k])}</td>
                <td className="py-1 text-right">{cell(report.skipped[k])}</td>
                <td className="py-1 text-right text-destructive">{cell(report.deleted[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(report.sections?.length ?? 0) > 0 && (
        <ul className="space-y-1" data-testid="sections">
          {report.sections!.map((s) => (
            <li key={s.name}>
              <strong>{SECTION_LABELS[s.name] ?? s.name}</strong>: {s.outcome === 'skipped' ? 'not restored. ' : ''}
              <span className="text-muted-foreground">{s.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {(report.to_finish?.length ?? 0) > 0 && (
        <div className="rounded-md border p-3" data-testid="to-finish">
          <p className="font-medium">{report.dry_run ? 'Left for you to do afterwards' : 'To finish by hand'}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {report.to_finish!.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      {report.warnings.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-amber-700 dark:text-amber-400">
          {report.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
