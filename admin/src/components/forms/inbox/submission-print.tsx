'use client';

/** Print view of one entry: answers and workflow fields on a plain page. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formsApi } from '@/lib/forms/api';
import type { Submission } from '@/lib/forms/types';
import { useFormWorkspace } from '../form-workspace';
import { formatDate, humanize } from '../ui';
import { AnswerValue, useEntryDefinition } from './submission-detail';

const PRINT_CSS = `@media print {
  aside, header, nav, [role="toolbar"], .print\\:hidden { display: none !important; }
  main { padding: 0 !important; overflow: visible !important; background: white !important; }
  body { background: white !important; color: black !important; }
}`;

export function SubmissionPrint({ sid }: { sid: string }) {
  const { form } = useFormWorkspace();
  const [s, setS] = useState<Submission | null>(null);
  const [error, setError] = useState<string | null>(null);
  const def = useEntryDefinition(form.id, form.definition, s?.version);
  useEffect(() => {
    formsApi.submission(sid).then(setS).catch((e) => setError((e as Error).message));
  }, [sid]);

  return (
    <div className="mx-auto max-w-3xl p-6">
      <style>{PRINT_CSS}</style>
      <div className="mb-6 flex gap-2 print:hidden">
        <Button asChild variant="outline" className="h-11">
          <Link href={`/content/forms/${form.id}/entries/${sid}`}>
            <ArrowLeft className="mr-1.5 h-4 w-4" /> Back
          </Link>
        </Button>
        <Button type="button" className="h-11" onClick={() => window.print()} disabled={!s}>
          <Printer className="mr-1.5 h-4 w-4" /> Print
        </Button>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {s && (
        <article className="rounded-lg border bg-card p-6 print:border-0 print:p-0">
          <header className="mb-4 border-b pb-4">
            <h1 className="font-display text-2xl font-semibold">{form.name}</h1>
            <p className="text-sm text-muted-foreground">
              Entry {s.id} · received {formatDate(s.createdAt)}
              {s.version ? ` · version ${s.version}` : ''}
            </p>
            <p className="mt-1 text-sm">
              Status: {humanize(s.status)}
              {s.disposition ? ` · Disposition: ${humanize(s.disposition)}` : ''}
              {s.assignee ? ` · Assignee: ${s.assignee}` : ''}
              {s.score !== null ? ` · Score: ${s.score}` : ''}
            </p>
          </header>
          <dl className="space-y-3">
            {def.fields
              .filter((f) => !['statement', 'heading', 'section', 'hidden'].includes(f.type))
              .map((f) => (
                <div key={f.key} className="break-inside-avoid">
                  <dt className="text-sm font-semibold">{f.label || f.key}</dt>
                  <dd className="text-sm">
                    <AnswerValue field={f} value={s.answers[f.key]} />
                  </dd>
                </div>
              ))}
          </dl>
        </article>
      )}
    </div>
  );
}
