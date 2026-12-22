import type { Refusal } from '@/lib/content-refusal';

/** Why the last save or publish was refused, above the fields: nothing that was typed is lost */
export function RefusedContent({ refusal }: { refusal: Refusal | null }) {
  if (!refusal) return null;
  return (
    <div role="alert" className="mb-6 rounded-md border border-destructive/50 bg-destructive/5 p-4 text-sm">
      <p className="font-medium text-destructive">{refusal.published ? 'Not published yet. Fix this first:' : 'Not saved. Fix this first:'}</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {refusal.problems.map((p, i) => (
          <li key={`${p.path}-${i}`}>
            {p.message}
            {/[.[]/.test(p.path) && <span className="text-muted-foreground"> (in {p.path})</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
