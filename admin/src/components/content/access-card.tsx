'use client';

import { useId, useState } from 'react';
import { Lock, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { ACCESS_TAG, MAX_ACCESS_TAGS, PUBLIC_ACCESS, accessTag, sameAccess, type ContentAccess } from '@/lib/content-access';

interface AccessCardProps {
  /** As the item has it now */
  value: ContentAccess | undefined;
  /** Saves it. Access is the item's, not a draft's: it is in force once this resolves. */
  onSave: (access: ContentAccess) => Promise<void>;
}

/**
 * Who among the site's visitors may read an item (spec 073). Saved on its own, apart from the content: it takes
 * effect at once, for every language, published or not, so it is never part of an autosaved draft.
 * (Someone who may not write content, a Viewer, is told so by the save: the editors do not know roles.)
 */
export function AccessCard({ value, onSave }: AccessCardProps) {
  const stored = value ?? PUBLIC_ACCESS;
  const [mode, setMode] = useState(stored.mode);
  const [tags, setTags] = useState(stored.tags);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const id = useId();

  // The item was loaded again (or saved elsewhere): show what it has. (State adjusted while rendering, as React
  // recommends for "reset when a prop changes"; an effect would draw the old value first.)
  const storedKey = `${stored.mode}:${stored.tags.join(',')}`;
  const [seen, setSeen] = useState(storedKey);
  if (seen !== storedKey) {
    setSeen(storedKey);
    setMode(stored.mode);
    setTags(stored.tags);
  }

  const changed = !sameAccess({ mode, tags }, stored);

  function add(raw: string) {
    const added = raw.split(',').map(accessTag).filter((t) => ACCESS_TAG.test(t));
    if (added.length === 0) return;
    const next = [...new Set([...tags, ...added])];
    if (next.length > MAX_ACCESS_TAGS) {
      setMessage({ kind: 'error', text: `At most ${MAX_ACCESS_TAGS} tags.` });
      return;
    }
    setTags(next);
    setText('');
    setMessage(null);
  }

  async function save() {
    // What is still in the box counts: nobody means to leave a typed tag behind
    const pending = accessTag(text);
    const all = pending && ACCESS_TAG.test(pending) ? [...new Set([...tags, pending])] : tags;
    setBusy(true);
    setMessage(null);
    try {
      await onSave({ mode, tags: all });
      setTags(all);
      setText('');
      setMessage({ kind: 'ok', text: mode === 'restricted' ? 'Saved. Only visitors with one of these tags can read it now.' : 'Saved. Anyone can read it now.' });
    } catch (error) {
      setMessage({ kind: 'error', text: error instanceof Error && error.message ? error.message : 'Could not save the access setting.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {stored.mode === 'restricted' && <Lock className="h-4 w-4" aria-hidden="true" />}
          Visitor access
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <RadioGroup value={mode} onValueChange={(v) => setMode(v === 'restricted' ? 'restricted' : 'public')} disabled={busy} aria-label="Who can read this on the site">
          <div className="flex min-h-11 items-center gap-3">
            <RadioGroupItem value="public" id={`${id}-public`} />
            <Label htmlFor={`${id}-public`} className="font-normal">Everyone</Label>
          </div>
          <div className="flex min-h-11 items-center gap-3">
            <RadioGroupItem value="restricted" id={`${id}-restricted`} />
            <Label htmlFor={`${id}-restricted`} className="font-normal">Only visitors with a tag</Label>
          </div>
        </RadioGroup>

        {mode === 'restricted' && (
          <div className="space-y-2">
            <Label htmlFor={`${id}-tag`}>Access tags</Label>
            {tags.length > 0 && (
              <ul className="flex flex-wrap gap-2" aria-label="Access tags">
                {tags.map((tag) => (
                  <li key={tag} className="inline-flex items-center gap-1 rounded-md border bg-muted px-2 py-1 text-sm">
                    <span className="font-mono">{tag}</span>
                    <button type="button" className="inline-flex h-6 w-6 items-center justify-center rounded hover:bg-background" onClick={() => setTags(tags.filter((t) => t !== tag))} disabled={busy} aria-label={`Remove ${tag}`}>
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                  </li>
                ))}
              </ul>
            )}
            <Input
                id={`${id}-tag`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    add(text);
                  }
                }}
                onBlur={() => add(text)}
                placeholder="members"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                disabled={busy}
                className="min-h-11"
              />
            <p className="text-xs text-muted-foreground">
              A visitor with any one of these can read it. Your site says which tags a visitor holds.
            </p>
            {tags.length === 0 && !accessTag(text) && (
              <p className="text-sm text-amber-700 dark:text-amber-400" role="status">
                With no tag, no visitor can read it.
              </p>
            )}
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Takes effect when you save it here, for every language, whether or not the item has unpublished changes. Images and files stay public.
        </p>

        {message && (
          <p className={message.kind === 'ok' ? 'text-sm text-green-700 dark:text-green-400' : 'text-sm text-destructive'} role={message.kind === 'ok' ? 'status' : 'alert'}>
            {message.text}
          </p>
        )}

        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={save} disabled={busy || (!changed && !accessTag(text))}>
            {busy ? 'Saving…' : 'Save access'}
          </Button>
      </CardContent>
    </Card>
  );
}

/** In a list of items: a small mark on one that only some visitors may read. Nothing for a public item. */
export function RestrictedBadge({ access }: { access: ContentAccess | undefined }) {
  if (access?.mode !== 'restricted') return null;
  const who = access.tags.length ? `Only visitors with: ${access.tags.join(', ')}` : 'No visitor can read it: it has no access tag';
  return (
    <span className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs text-muted-foreground" title={who}>
      <Lock className="h-3 w-3" aria-hidden="true" />
      <span>Members only</span>
      <span className="sr-only">. {who}</span>
    </span>
  );
}
