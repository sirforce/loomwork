'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MediaField } from '@/components/content/fields/media-field';
import {
  SCHEMA_TYPES,
  SEO_LIMITS,
  firstParagraph,
  generateAnswer,
  generateDescription,
  stripHtml,
  type ResolvedSeo,
  type SeoFields,
} from '@/lib/seo';
import { CharCounter } from './char-counter';
import { SearchPreview } from './search-preview';
import { SharePreviews } from './share-previews';
import { SeoChecklist } from './seo-checklist';
import { FaqEditor } from './faq-editor';
import { HowToEditor } from './howto-editor';

export interface SeoPanelContext {
  /** The item's own title */
  title: string;
  /** The item's text or HTML, for generating and checking */
  text: string;
  url: string | null;
  siteName: string | null;
  /** The item's own image (featured / hero), used when no sharing image is set */
  image: string | null;
  imageAlt: string | null;
  /** The API's resolved block, for fallbacks the Admin UI can't compute (templates, site defaults) */
  resolved?: ResolvedSeo | null | undefined;
}

interface SeoPanelProps {
  value: SeoFields;
  onChange: (seo: SeoFields) => void;
  context: SeoPanelContext;
}

const textareaClass =
  'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** The SEO tab of the page, post and collection item editors (spec 039). */
export function SeoPanel({ value, onChange, context }: SeoPanelProps) {
  const set = (patch: Partial<SeoFields>) => onChange({ ...value, ...patch });
  const [jsonText, setJsonText] = useState(value.json_ld_extra ? JSON.stringify(value.json_ld_extra, null, 2) : '');
  const [jsonError, setJsonError] = useState<string | null>(null);

  const r = context.resolved;
  const title = value.title || r?.title || context.title;
  const description = value.description || (r && !value.description ? r.description : '') || '';
  const image = value.og_image || r?.open_graph.image || context.image || null;
  const imageAlt = value.og_image_alt || (image === context.image ? context.imageAlt : null) || r?.open_graph.image_alt || null;
  const url = value.canonical_url || r?.canonical || context.url;
  const words = value.answer?.trim() ? value.answer.trim().split(/\s+/).length : 0;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Search</CardTitle>
            <CardDescription>How this appears in search results.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="seo-title">SEO title</Label>
                <CharCounter length={(value.title ?? '').length} recommended={SEO_LIMITS.title.recommended} max={SEO_LIMITS.title.max} />
              </div>
              <Input
                id="seo-title"
                value={value.title ?? ''}
                maxLength={SEO_LIMITS.title.max}
                placeholder={r?.title || context.title}
                onChange={(e) => set({ title: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="seo-description">Meta description</Label>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ description: generateDescription(context.text) })} disabled={!stripHtml(context.text)}>
                    <Sparkles className="mr-1 h-3.5 w-3.5" />
                    Generate description
                  </Button>
                  <CharCounter length={(value.description ?? '').length} recommended={SEO_LIMITS.description.recommended} max={SEO_LIMITS.description.max} />
                </div>
              </div>
              <textarea
                id="seo-description"
                rows={3}
                className={textareaClass}
                value={value.description ?? ''}
                maxLength={SEO_LIMITS.description.max}
                placeholder={r?.description ?? 'A short summary for search results'}
                onChange={(e) => set({ description: e.target.value })}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="seo-keyword">Focus keyword</Label>
                <Input id="seo-keyword" value={value.focus_keyword ?? ''} maxLength={100} placeholder="cold brew" onChange={(e) => set({ focus_keyword: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="seo-canonical">Canonical URL</Label>
                <Input id="seo-canonical" type="url" value={value.canonical_url ?? ''} placeholder={r?.url ?? 'https://'} onChange={(e) => set({ canonical_url: e.target.value })} />
              </div>
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="flex min-h-[44px] items-center gap-2 text-sm">
                <Switch checked={!!value.noindex} onCheckedChange={(v) => set({ noindex: v })} aria-label="Hide from search engines (noindex)" />
                Hide from search engines (noindex)
              </label>
              <label className="flex min-h-[44px] items-center gap-2 text-sm">
                <Switch checked={!!value.nofollow} onCheckedChange={(v) => set({ nofollow: v })} aria-label="Don't follow links (nofollow)" />
                Don&apos;t follow links (nofollow)
              </label>
            </div>
            <SearchPreview title={title} description={description} url={url} siteName={r?.open_graph.site_name ?? context.siteName} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Sharing</CardTitle>
            <CardDescription>How links to this look on social networks and in chat.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="seo-og-title">Share title</Label>
                  <CharCounter length={(value.og_title ?? '').length} recommended={SEO_LIMITS.title.recommended} max={SEO_LIMITS.title.max} />
                </div>
                <Input id="seo-og-title" value={value.og_title ?? ''} maxLength={SEO_LIMITS.title.max} placeholder={title} onChange={(e) => set({ og_title: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>X card</Label>
                <Select value={value.twitter_card ?? 'auto'} onValueChange={(v) => set({ twitter_card: v === 'auto' ? null : (v as SeoFields['twitter_card']) })}>
                  <SelectTrigger aria-label="X card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Automatic</SelectItem>
                    <SelectItem value="summary_large_image">Large image</SelectItem>
                    <SelectItem value="summary">Small</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="seo-og-description">Share description</Label>
                <CharCounter length={(value.og_description ?? '').length} recommended={SEO_LIMITS.description.recommended} max={SEO_LIMITS.description.max} />
              </div>
              <textarea id="seo-og-description" rows={2} className={textareaClass} value={value.og_description ?? ''} maxLength={SEO_LIMITS.description.max} placeholder={description} onChange={(e) => set({ og_description: e.target.value })} />
            </div>
            <MediaField
              field={{ key: 'og_image', name: 'Sharing image (1200 × 630 works everywhere)', type: 'media' }}
              value={value.og_image ?? null}
              onChange={(v) => set({ og_image: (v as string | null) ?? null })}
            />
            <div className="space-y-2">
              <Label htmlFor="seo-og-alt">Image alt text</Label>
              <Input id="seo-og-alt" value={value.og_image_alt ?? ''} maxLength={500} placeholder={imageAlt ?? 'Describe the image'} onChange={(e) => set({ og_image_alt: e.target.value })} />
            </div>
            <SharePreviews
              title={value.og_title || title}
              description={value.og_description || description}
              image={image}
              imageAlt={imageAlt}
              url={url}
              siteName={r?.open_graph.site_name ?? context.siteName}
              twitterCard={value.twitter_card ?? (image ? 'summary_large_image' : 'summary')}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Answer engines</CardTitle>
            <CardDescription>A direct answer, questions and steps that assistants and rich results can use.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="seo-answer">Answer summary</Label>
                <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => set({ answer: generateAnswer(context.text) })} disabled={!stripHtml(context.text)}>
                    <Sparkles className="mr-1 h-3.5 w-3.5" />
                    Generate answer
                  </Button>
                  <span className={`text-xs tabular-nums ${words && (words < 40 || words > 60) ? 'text-amber-700 dark:text-amber-400' : 'text-muted-foreground'}`}>{words} words (40-60)</span>
                </div>
              </div>
              <textarea id="seo-answer" rows={3} className={textareaClass} value={value.answer ?? ''} maxLength={1000} placeholder="Answer the main question this content answers, in 40-60 words." onChange={(e) => set({ answer: e.target.value })} />
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">FAQ</h3>
              <FaqEditor value={value.faq ?? []} onChange={(faq) => set({ faq })} />
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">How-to</h3>
              <HowToEditor value={value.howto} onChange={(howto) => set({ howto })} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Structured data</CardTitle>
            <CardDescription>Override the schema.org type, or add JSON-LD of your own.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="seo-schema-type">Schema type</Label>
              <Input id="seo-schema-type" list="seo-schema-types" value={value.schema_type ?? ''} placeholder="From the content type" onChange={(e) => set({ schema_type: e.target.value })} />
              <datalist id="seo-schema-types">
                {SCHEMA_TYPES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="seo-jsonld">Extra JSON-LD</Label>
              <textarea
                id="seo-jsonld"
                rows={5}
                className={`${textareaClass} font-mono`}
                value={jsonText}
                placeholder='{ "@context": "https://schema.org", "@type": "VideoObject", ... }'
                onChange={(e) => setJsonText(e.target.value)}
                onBlur={() => {
                  if (!jsonText.trim()) {
                    setJsonError(null);
                    set({ json_ld_extra: null });
                    return;
                  }
                  try {
                    const parsed = JSON.parse(jsonText);
                    if (typeof parsed !== 'object' || parsed === null) throw new Error('Must be an object or a list of objects');
                    setJsonError(null);
                    set({ json_ld_extra: parsed });
                  } catch (e) {
                    setJsonError(e instanceof Error ? e.message : 'Invalid JSON');
                  }
                }}
              />
              {jsonError && <p className="text-sm text-destructive">{jsonError}</p>}
            </div>
            {r && r.json_ld.length > 0 && (
              <p className="text-xs text-muted-foreground">Published as: {r.json_ld.map((n) => String(n['@type'])).join(', ')}</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Checklist</CardTitle>
          </CardHeader>
          <CardContent>
            <SeoChecklist
              input={{
                title,
                description,
                focusKeyword: value.focus_keyword ?? '',
                firstParagraph: firstParagraph(context.text),
                image: image ?? '',
                imageAlt: imageAlt ?? '',
                answer: value.answer ?? '',
              }}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
