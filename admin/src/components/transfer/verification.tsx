'use client';

/**
 * What a check of a package against its checksums found (spec 064 §4): one line when all is well, and a notice
 * with an explicit choice when something is damaged.
 */
import { AlertTriangle, ShieldCheck, ShieldQuestion } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import type { VerifyReport } from '@/lib/transfer-client';

const LABELS: Record<string, string> = {
  components: 'components', page_types: 'page types', collections: 'collections', authors: 'authors', categories: 'categories', tags: 'tags',
  pages: 'pages', posts: 'blog posts', collection_items: 'collection items', media: 'the media list',
  redirects: 'redirects', forms: 'forms', site: 'site settings', manifest: 'the manifest',
};
export const sectionLabel = (name: string) => LABELS[name] ?? name;

/** The damaged parts, in words. */
export function damageSummary(v: VerifyReport): string[] {
  return [
    ...(v.manifest_ok ? [] : ['the manifest (the list of checksums itself)']),
    ...v.damaged.filter((d) => d !== 'manifest').map(sectionLabel),
    ...v.media.damaged.map((f) => `media file ${f}`),
  ];
}

/** One line: verified, nothing to check against, or damaged. */
export function VerificationLine({ report }: { report: VerifyReport }) {
  if (!report.verifiable && report.ok) {
    return (
      <p className="flex items-start gap-2 text-xs text-muted-foreground" data-testid="verification">
        <ShieldQuestion className="mt-0.5 h-4 w-4 shrink-0" />
        This package has no checksums (it was made by an older version, by a tool, or edited by hand), so it cannot be verified.
      </p>
    );
  }
  if (report.ok) {
    return (
      <p className="flex items-start gap-2 text-xs text-muted-foreground" data-testid="verification">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        Verified: {report.sections.length} sections{report.media.files ? ` and ${report.media.files} media files` : ''} match their checksums.
      </p>
    );
  }
  return (
    <p className="flex items-start gap-2 text-xs text-destructive" data-testid="verification">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      Damaged: {damageSummary(report).join(', ')}.
    </p>
  );
}

/** A damaged package: what is wrong, that nothing was changed, and the choice to go on without the damaged parts. */
export function DamageNotice({
  report,
  skip,
  onSkipChange,
  action,
}: {
  report: VerifyReport;
  skip: boolean;
  onSkipChange: (skip: boolean) => void;
  /** For the wording */
  action: 'import' | 'restore';
}) {
  const parts = damageSummary(report);
  const canSkip = report.verifiable;
  return (
    <div role="alert" className="space-y-2 rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm" data-testid="damage-notice">
      <p className="flex items-center gap-2 font-medium text-destructive">
        <AlertTriangle className="h-4 w-4" /> This package is damaged. Nothing has been changed.
      </p>
      <p>These parts do not match their checksums, so the file was cut off, changed or damaged in storage:</p>
      <ul className="list-disc pl-5">
        {parts.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      {canSkip ? (
        <label className="flex items-start gap-2 pt-1">
          <Checkbox checked={skip} onCheckedChange={(v) => onSkipChange(v === true)} className="mt-0.5" />
          <span>
            Leave out the damaged parts and {action} the rest. The damaged parts are skipped whole; this is recorded in the audit log.
          </span>
        </label>
      ) : (
        <p>The package has no usable list of checksums, so its parts cannot be told apart. It cannot be {action === 'restore' ? 'restored' : 'imported'}.</p>
      )}
    </div>
  );
}
