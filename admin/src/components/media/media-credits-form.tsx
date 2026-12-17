'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { creditsPatch, MEDIA_CREDIT_FIELDS, type MediaCreditKey, type MediaCredits } from '@/lib/media/credits';

interface MediaCreditsFormProps {
  asset: MediaCredits & { id: string };
  canEdit: boolean;
  readOnlyReason: string | null;
  /** Sends the changed fields (PATCH media/:id/); throws to show an error. */
  onSave: (patch: MediaCredits) => Promise<void>;
}

const valuesOf = (asset: MediaCredits) =>
  Object.fromEntries(MEDIA_CREDIT_FIELDS.map((f) => [f.key, asset[f.key] ?? ''])) as Record<MediaCreditKey, string>;

/** Credit and licence of one media item (spec 063), in the media library's detail view. */
export function MediaCreditsForm({ asset, canEdit, readOnlyReason, onSave }: MediaCreditsFormProps) {
  const [values, setValues] = useState(() => valuesOf(asset));
  const [errors, setErrors] = useState<Partial<Record<MediaCreditKey, string>>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValues(valuesOf(asset));
    setErrors({});
    setStatus(null);
  }, [asset]);

  async function save() {
    const result = creditsPatch(asset, values);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    if (!Object.keys(result.patch).length) {
      setStatus('No changes to save');
      return;
    }
    setSaving(true);
    try {
      await onSave(result.patch);
      setStatus('Saved');
    } catch (e) {
      setStatus(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={`credits-${asset.id}`} className="space-y-3 border-t pt-4">
      <div>
        <h3 id={`credits-${asset.id}`} className="text-sm font-semibold">
          Credit and licence
        </h3>
        <p className="text-xs text-muted-foreground">
          Used for image credits and licence details in search results (structured data on every page that shows this file).
        </p>
        {!canEdit && readOnlyReason && <p className="mt-1 text-xs text-muted-foreground">{readOnlyReason}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {MEDIA_CREDIT_FIELDS.map((f) => {
          const id = `media-${asset.id}-${f.key}`;
          return (
            <div key={f.key} className="space-y-1">
              <Label htmlFor={id}>{f.label}</Label>
              <Input
                id={id}
                type={f.type}
                inputMode={f.type === 'url' ? 'url' : undefined}
                maxLength={500}
                className="min-h-[44px]"
                value={values[f.key]}
                readOnly={!canEdit}
                aria-invalid={errors[f.key] ? true : undefined}
                aria-describedby={errors[f.key] ? `${id}-error` : undefined}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              />
              {errors[f.key] ? (
                <p id={`${id}-error`} className="text-xs text-destructive">
                  {errors[f.key]}
                </p>
              ) : (
                f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>
              )}
            </div>
          );
        })}
      </div>
      {canEdit && (
        <div className="flex items-center gap-3">
          <Button type="button" className="min-h-[44px]" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save credit and licence'}
          </Button>
          {status && (
            <span role="status" className="text-sm text-muted-foreground">
              {status}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
