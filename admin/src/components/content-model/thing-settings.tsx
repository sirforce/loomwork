'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, Notice, Setting } from './controls';
import type { ModelThing, TypeSeo } from '@/lib/content-model/client';
import { seoRef, type Draft } from '@/lib/content-model/draft';

export interface Basics { name: string; description: string; seo: TypeSeo | undefined }
interface Props {
  thing: ModelThing;
  value: Basics;
  draft: Draft;
  canEdit: boolean;
  dirty: boolean;
  onChange: (value: Basics) => void;
  onRename: (key: string) => void;
  onDelete: () => void;
  /** The page types that show a component, by the names people know */
  usedBy?: string[];
}

/** Everything about a page type, collection or component that is not a field */
export function ThingSettings({ thing, value, draft, canEdit, dirty, onChange, onRename, onDelete, usedBy = thing.usedBy }: Props) {
  const [key, setKey] = useState(thing.key);
  const component = thing.kind === 'components';
  const seo = value.seo ?? {};
  const set = (change: Partial<TypeSeo>) => onChange({ ...value, seo: { ...seo, ...change } });
  const pattern = thing.seo?.url_pattern ?? '';
  const of = (...types: string[]) => draft.filter((f) => types.includes(f.def.type));
  const field = (name: 'description_field' | 'image_field', label: string, hint: string, choices: Draft) => {
    // Older settings name a field without `fields.`
    const stored = seo[name] ?? '';
    const value_ = choices.map(seoRef).find((ref) => ref === stored || ref === `fields.${stored}`) ?? stored;
    return (
    <Setting id={name} label={label} hint={hint}>
      <NativeSelect id={name} value={value_} onChange={(e) => set({ [name]: e.target.value || null })}>
        <option value="">Chosen automatically</option>
        {value_ && !choices.some((f) => seoRef(f) === value_) && <option value={value_}>{value_}</option>}
        {choices.map((f) => <option key={f.uid} value={seoRef(f)}>{f.def.name || f.key}</option>)}
      </NativeSelect>
    </Setting>
    );
  };
  return (
    <div className="space-y-8">
      <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <Setting id="thing-name" label="Name"><Input id="thing-name" value={value.name} maxLength={component ? 200 : 255} onChange={(e) => onChange({ ...value, name: e.target.value })} className="h-11" /></Setting>
          {component ? (
            <Setting id="thing-key" label="Key" hint={canEdit && dirty && key !== thing.key ? <span className="text-amber-700 dark:text-amber-300">Save or discard your changes first.</span> : 'It names the block in content. Another key renames the blocks everywhere at once, and sites have to know the new name.'}>
              <div className="flex gap-2">
                <Input id="thing-key" value={key} autoCapitalize="none" spellCheck={false} onChange={(e) => setKey(e.target.value)} className="h-11 font-mono text-sm" />
                {canEdit && key !== thing.key && <Button type="button" variant="outline" className="h-11" disabled={dirty || !/^[a-z][a-z0-9_-]*$/.test(key)} onClick={() => onRename(key)}>Rename…</Button>}
              </div>
            </Setting>
          ) : (
            <Setting id="thing-key" label={thing.kind === 'page-types' ? 'Slug' : 'Key'} hint="Fixed: it is part of the addresses sites read content from."><Input id="thing-key" value={thing.key} readOnly className="h-11 bg-muted font-mono text-sm" /></Setting>
          )}
        </div>
        {component && <Setting id="thing-description" label="Description" hint="For the people who choose blocks."><Input id="thing-description" value={value.description} maxLength={1000} onChange={(e) => onChange({ ...value, description: e.target.value })} className="h-11" /></Setting>}
      </fieldset>

      {!component && (
        <fieldset disabled={!canEdit} className="min-w-0 space-y-4">
          <legend className="text-lg font-semibold">Search engines and addresses</legend>
          <div className="grid gap-4 md:grid-cols-2">
            <Setting id="url_pattern" label="Address on your site" hint="Such as /services/{slug}. Used for sitemaps, canonical links and redirects."><Input id="url_pattern" value={seo.url_pattern ?? ''} placeholder={`/${thing.key}/{slug}`} onChange={(e) => set({ url_pattern: e.target.value })} className="h-11 font-mono text-sm" /></Setting>
            <Setting id="schema_type" label="Schema.org type" hint="Such as Article, Service or Product."><Input id="schema_type" value={seo.schema_type ?? ''} onChange={(e) => set({ schema_type: e.target.value })} className="h-11" /></Setting>
            <Setting id="title_template" label="Title in search results" hint="{title} and {site_name} are filled in. So are fields, as {item.price}."><Input id="title_template" value={seo.title_template ?? ''} placeholder="{title} | {site_name}" onChange={(e) => set({ title_template: e.target.value })} className="h-11" /></Setting>
            <Setting id="description_template" label="Description, when an item has none"><Input id="description_template" value={seo.description_template ?? ''} onChange={(e) => set({ description_template: e.target.value })} className="h-11" /></Setting>
            {field('description_field', 'Field for the description', 'Its text is used when there is no other.', of('short_text', 'long_text', 'wysiwyg'))}
            {field('image_field', 'Field for the image', 'Shown when a page is shared.', of('media'))}
          </div>
          {pattern !== '' && (seo.url_pattern ?? '') !== pattern && <Notice>Every address of this {thing.kind === 'page-types' ? 'page type' : 'collection'} changes. No redirects are made from the old ones: add them under Settings → Redirects, and change your site at the same time.</Notice>}
        </fieldset>
      )}

      {canEdit && (
        <section aria-label="Delete" className="space-y-2 rounded-md border border-destructive/40 p-4">
          <h2 className="font-medium">Delete this {component ? 'component' : thing.kind === 'page-types' ? 'page type' : 'collection'}</h2>
          <p className="text-sm text-muted-foreground">
            {thing.count > 0 ? (component ? `It is used by ${usedBy.join(', ')}. Take it out there first.` : `It still has ${thing.count.toLocaleString('en-US')} ${thing.kind === 'page-types' ? (thing.count === 1 ? 'page' : 'pages') : thing.count === 1 ? 'item' : 'items'}. Delete ${thing.count === 1 ? 'it' : 'them'} first.`) : 'Its history goes with it. Only a backup made before still has it.'}
          </p>
          <Button type="button" variant="destructive" className="h-11" disabled={thing.count > 0} onClick={onDelete}>Delete</Button>
        </section>
      )}
    </div>
  );
}
