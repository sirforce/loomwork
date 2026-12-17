import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { SeoFields } from '@/lib/seo';

type HowTo = NonNullable<SeoFields['howto']>;

const textareaClass =
  'flex min-h-[60px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** Steps for HowTo structured data. */
export function HowToEditor({ value, onChange }: { value: HowTo | null | undefined; onChange: (howto: HowTo | null) => void }) {
  const howto: HowTo = value ?? { name: '', total_time: '', steps: [] };
  const set = (patch: Partial<HowTo>) => onChange({ ...howto, ...patch });
  const setStep = (i: number, patch: Partial<HowTo['steps'][number]>) => set({ steps: howto.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="howto-name">Name</Label>
          <Input id="howto-name" value={howto.name ?? ''} maxLength={255} onChange={(e) => set({ name: e.target.value })} placeholder="Make cold brew" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="howto-time">Total time (ISO 8601)</Label>
          <Input id="howto-time" value={howto.total_time ?? ''} onChange={(e) => set({ total_time: e.target.value })} placeholder="PT12H" />
        </div>
      </div>
      {howto.steps.map((step, i) => (
        <div key={i} className="space-y-2 rounded-md border bg-card p-3">
          <div className="flex items-center justify-between">
            <Label htmlFor={`howto-step-${i}`}>Step {i + 1}</Label>
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove step ${i + 1}`} onClick={() => set({ steps: howto.steps.filter((_, j) => j !== i) })}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
          <Input value={step.name ?? ''} maxLength={255} aria-label={`Step ${i + 1} name`} onChange={(e) => setStep(i, { name: e.target.value })} placeholder="Short name (optional)" />
          <textarea id={`howto-step-${i}`} className={textareaClass} value={step.text} onChange={(e) => setStep(i, { text: e.target.value })} placeholder="What to do" />
          <Input type="url" value={step.image ?? ''} aria-label={`Step ${i + 1} image URL`} onChange={(e) => setStep(i, { image: e.target.value || null })} placeholder="Image URL (optional)" />
        </div>
      ))}
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" disabled={howto.steps.length >= 100} onClick={() => set({ steps: [...howto.steps, { name: '', text: '' }] })}>
          <Plus className="mr-2 h-4 w-4" />
          Add step
        </Button>
        {value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            Remove how-to
          </Button>
        )}
      </div>
    </div>
  );
}
