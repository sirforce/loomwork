import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { FaqEntry } from '@/lib/seo';

export const FAQ_MAX = 50;

const textareaClass =
  'flex min-h-[72px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** Questions and answers; emitted as FAQPage structured data. */
export function FaqEditor({ value, onChange }: { value: FaqEntry[]; onChange: (faq: FaqEntry[]) => void }) {
  const update = (i: number, patch: Partial<FaqEntry>) => onChange(value.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  return (
    <div className="space-y-4">
      {value.map((q, i) => (
        <div key={i} className="space-y-2 rounded-md border bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={`faq-q-${i}`}>Question {i + 1}</Label>
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove question ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <Input id={`faq-q-${i}`} value={q.question} maxLength={255} onChange={(e) => update(i, { question: e.target.value })} placeholder="How long does cold brew take?" />
          <Label htmlFor={`faq-a-${i}`} className="sr-only">
            Answer {i + 1}
          </Label>
          <textarea id={`faq-a-${i}`} aria-label={`Answer ${i + 1}`} className={textareaClass} value={q.answer} maxLength={5000} onChange={(e) => update(i, { answer: e.target.value })} placeholder="Answer" />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" disabled={value.length >= FAQ_MAX} onClick={() => onChange([...value, { question: '', answer: '' }])}>
        <Plus className="mr-2 h-4 w-4" />
        Add question
      </Button>
      {value.length >= FAQ_MAX && <p className="text-xs text-muted-foreground">Up to {FAQ_MAX} questions.</p>}
    </div>
  );
}
