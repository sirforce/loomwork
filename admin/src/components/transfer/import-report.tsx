import type { ImportReport } from '@/lib/transfer-client';

const KIND_LABELS: Record<string, string> = {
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
};

/** What an import or restore did, or (dry run) would do, per kind of content. */
export function ImportReportView({ report }: { report: ImportReport }) {
  const rows = Object.keys(KIND_LABELS).filter(
    (k) => (report.created[k] ?? 0) + (report.updated[k] ?? 0) + (report.skipped[k] ?? 0) + (report.deleted[k] ?? 0) > 0
  );
  const cell = (n: number | undefined) => (n ? n : <span className="text-muted-foreground">–</span>);

  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        {report.dry_run ? 'Preview: nothing has been changed yet.' : 'Done.'} Mode: <strong>{report.mode.replace('_', ' ')}</strong>
      </p>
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
