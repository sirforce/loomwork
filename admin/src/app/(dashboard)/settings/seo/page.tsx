'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, Save, ClipboardCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { CharCounter } from '@/components/seo/char-counter';
import { ShareCardsSection } from '@/components/seo/share-cards-section';
import { AI_CRAWLERS, seoApi, type SiteSettings } from '@/lib/seo';
import { useTenant } from '@/lib/tenant-context';
import { canChangeSiteSettings, useViewerAccess } from '@/lib/viewer-access';

const textareaClass =
  'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

const ORG_TYPES = ['Organization', 'LocalBusiness', 'Restaurant', 'CafeOrCoffeeShop', 'Store', 'Person'];
const LLM_TYPES = [
  ['pages', 'Pages'],
  ['posts', 'Blog posts'],
] as const;

/** Drop empty strings and empty objects so the API stores only what is set. */
function compact<T>(value: T): T | undefined {
  if (typeof value === 'string') return (value.trim() === '' ? undefined : value) as T | undefined;
  if (Array.isArray(value)) return (value.length ? value : undefined) as T | undefined;
  if (value && typeof value === 'object') {
    const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, compact(v)]).filter(([, v]) => v !== undefined));
    return (Object.keys(out).length ? out : undefined) as T | undefined;
  }
  return value ?? undefined;
}

export default function SeoSettingsPage() {
  const { currentEnvironment } = useTenant();
  const envName = currentEnvironment?.name ?? 'this environment';
  const isProduction = currentEnvironment?.type === 'PRODUCTION';
  // The content proxy refuses site settings changes below Admin
  const canEdit = canChangeSiteSettings(useViewerAccess());

  const [site, setSite] = useState<SiteSettings>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [robots, setRobots] = useState('');
  const [llms, setLlms] = useState('');

  const loadPreviews = useCallback(async () => {
    const [r, l] = await Promise.allSettled([seoApi.robotsTxt(), seoApi.llmsTxt()]);
    setRobots(r.status === 'fulfilled' ? r.value : 'Could not load robots.txt');
    setLlms(l.status === 'fulfilled' ? l.value : 'Could not load llms.txt');
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        setSite(await seoApi.getSite());
        await loadPreviews();
      } catch (e) {
        setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Failed to load settings' });
      } finally {
        setLoading(false);
      }
    })();
  }, [currentEnvironment?.id, loadPreviews]);

  const set = (patch: Partial<SiteSettings>) => setSite((s) => ({ ...s, ...patch }));
  const setOrg = (patch: NonNullable<SiteSettings['organization']>) => set({ organization: { ...(site.organization ?? {}), ...patch } });
  const setAddress = (patch: Record<string, string>) => setOrg({ address: { ...(site.organization?.address ?? {}), ...patch } });
  const crawlerAllowed = (agent: string) => (site.ai_crawlers?.[agent] ?? 'allow') === 'allow';
  const includeTypes = site.llms?.include_types ?? ['pages', 'posts'];

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const saved = await seoApi.saveSite(compact(site) ?? {});
      setSite(saved);
      setMessage({ kind: 'ok', text: 'Saved.' });
      await loadPreviews();
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Failed to save' });
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-muted-foreground">Loading…</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">SEO</h1>
          <p className="text-muted-foreground">
            Search, sharing and answer-engine settings for <strong>{envName}</strong>.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <Link href="/settings/seo/audit">
              <ClipboardCheck className="mr-2 h-4 w-4" /> SEO audit
            </Link>
          </Button>
          <Button onClick={save} disabled={saving || !canEdit}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save
          </Button>
        </div>
      </div>

      {!canEdit && (
        <p className="rounded-md border p-3 text-sm text-muted-foreground">
          Only admins and owners can change the SEO settings. You can look at them and run the SEO audit.
        </p>
      )}

      {message && (
        <p className={`rounded-md border p-3 text-sm ${message.kind === 'error' ? 'border-destructive/40 text-destructive' : 'text-muted-foreground'}`}>{message.text}</p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Site</CardTitle>
          <CardDescription>Used for titles, canonical URLs, sitemaps and sharing.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="site-name">Site name</Label>
              <CharCounter length={(site.name ?? '').length} recommended={60} max={255} />
            </div>
            <Input id="site-name" value={site.name ?? ''} maxLength={255} onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-url">Base URL</Label>
            <Input id="site-url" type="url" value={site.base_url ?? ''} placeholder="https://www.example.com" onChange={(e) => set({ base_url: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-sep">Title separator</Label>
            <Input id="site-sep" value={site.title_separator ?? ''} placeholder=" | " maxLength={10} onChange={(e) => set({ title_separator: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-locale">Default locale</Label>
            <Input id="site-locale" value={site.default_locale ?? ''} placeholder="en" maxLength={20} onChange={(e) => set({ default_locale: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-title-template">Default title template</Label>
            <Input
              id="site-title-template"
              value={site.seo_defaults?.title_template ?? ''}
              placeholder="{item.title} | {site.name}"
              maxLength={255}
              onChange={(e) => set({ seo_defaults: { ...(site.seo_defaults ?? {}), title_template: e.target.value } })}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-description-template">Default description template</Label>
            <Input
              id="site-description-template"
              value={site.seo_defaults?.description_template ?? ''}
              placeholder="{type.name}: {item.title}"
              maxLength={500}
              onChange={(e) => set({ seo_defaults: { ...(site.seo_defaults ?? {}), description_template: e.target.value } })}
            />
            <p className="text-xs text-muted-foreground">
              Used where a content type sets no template of its own. Variables: {'{item.title}'}, {'{item.<field>}'}, {'{site.name}'}, {'{type.name}'}, {'{locale}'},{' '}
              {'{page_number}'}. An empty one is removed together with the separator beside it.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-og">Default sharing image URL</Label>
            <Input id="site-og" type="url" value={site.default_og_image ?? ''} placeholder="https://…/og-default.jpg" onChange={(e) => set({ default_og_image: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-x">X handle</Label>
            <Input id="site-x" value={site.twitter_site ?? ''} placeholder="@yourbrand" maxLength={50} onChange={(e) => set({ twitter_site: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-posts">Blog post URL pattern</Label>
            <Input id="site-posts" value={site.posts?.url_pattern ?? ''} placeholder="/blog/{slug}" onChange={(e) => set({ posts: { ...(site.posts ?? {}), url_pattern: e.target.value } })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="site-search">Site search URL (enables the search box in results)</Label>
            <Input id="site-search" type="url" value={site.search_url_template ?? ''} placeholder="https://www.example.com/search?q={search_term_string}" onChange={(e) => set({ search_url_template: e.target.value })} />
          </div>
          <label className="flex min-h-[44px] items-center gap-3 text-sm sm:col-span-2">
            <Switch checked={!!site.noindex} onCheckedChange={(v) => set({ noindex: v })} aria-label="Keep this environment out of search engines" />
            <span>
              Keep this environment out of search engines (noindex)
              {site.noindex && isProduction && <span className="block text-destructive">This is a production environment: search engines will drop the whole site.</span>}
              {!isProduction && <span className="block text-muted-foreground">Non-production environments are noindex by default.</span>}
            </span>
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Organization</CardTitle>
          <CardDescription>Published as Organization (or local business) structured data on every page.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="org-name">Name</Label>
            <Input id="org-name" value={site.organization?.name ?? ''} maxLength={255} onChange={(e) => setOrg({ name: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-type">Type</Label>
            <Input id="org-type" list="org-types" value={site.organization?.type ?? ''} placeholder="Organization" onChange={(e) => setOrg({ type: e.target.value })} />
            <datalist id="org-types">
              {ORG_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-logo">Logo URL</Label>
            <Input id="org-logo" type="url" value={site.organization?.logo ?? ''} onChange={(e) => setOrg({ logo: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-phone">Telephone</Label>
            <Input id="org-phone" type="tel" value={site.organization?.telephone ?? ''} onChange={(e) => setOrg({ telephone: e.target.value })} />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="org-same">Profiles (one URL per line)</Label>
            <textarea
              id="org-same"
              rows={3}
              className={textareaClass}
              value={(site.organization?.same_as ?? []).join('\n')}
              onChange={(e) => setOrg({ same_as: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean) })}
              placeholder="https://instagram.com/yourbrand"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-street">Street address</Label>
            <Input id="org-street" value={site.organization?.address?.street ?? ''} onChange={(e) => setAddress({ street: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-city">City</Label>
            <Input id="org-city" value={site.organization?.address?.locality ?? ''} onChange={(e) => setAddress({ locality: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-region">Region</Label>
            <Input id="org-region" value={site.organization?.address?.region ?? ''} onChange={(e) => setAddress({ region: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-postal">Postal code</Label>
            <Input id="org-postal" value={site.organization?.address?.postal_code ?? ''} onChange={(e) => setAddress({ postal_code: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-country">Country</Label>
            <Input id="org-country" value={site.organization?.address?.country ?? ''} onChange={(e) => setAddress({ country: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="org-hours">Opening hours (one per line)</Label>
            <textarea
              id="org-hours"
              rows={2}
              className={textareaClass}
              value={(site.organization?.opening_hours ?? []).join('\n')}
              onChange={(e) => setOrg({ opening_hours: e.target.value.split('\n').map((l) => l.trim()).filter(Boolean) })}
              placeholder="Mo-Fr 07:00-18:00"
            />
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>AI crawlers</CardTitle>
            <CardDescription>Allow or block crawlers that train or power AI assistants (robots.txt).</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            {AI_CRAWLERS.map((agent) => (
              <label key={agent} className="flex min-h-[44px] items-center justify-between gap-3 text-sm">
                <span className="font-mono">{agent}</span>
                <Switch
                  checked={crawlerAllowed(agent)}
                  aria-label={`Allow ${agent}`}
                  onCheckedChange={(v) => set({ ai_crawlers: { ...(site.ai_crawlers ?? {}), [agent]: v ? 'allow' : 'disallow' } })}
                />
              </label>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>llms.txt</CardTitle>
            <CardDescription>A summary and links that help AI assistants understand the site.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="llms-summary">Summary</Label>
              <textarea
                id="llms-summary"
                rows={3}
                className={textareaClass}
                maxLength={2000}
                value={site.llms?.summary ?? ''}
                onChange={(e) => set({ llms: { ...(site.llms ?? {}), summary: e.target.value } })}
                placeholder="What the site is about, in a sentence or two."
              />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium">Include</p>
              {LLM_TYPES.map(([key, label]) => (
                <label key={key} className="flex min-h-[44px] items-center justify-between gap-3 text-sm">
                  {label}
                  <Switch
                    checked={includeTypes.includes(key)}
                    aria-label={`Include ${label}`}
                    onCheckedChange={(v) =>
                      set({ llms: { ...(site.llms ?? {}), include_types: v ? [...new Set([...includeTypes, key])] : includeTypes.filter((t) => t !== key) } })
                    }
                  />
                </label>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <ShareCardsSection environmentName={envName} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>robots.txt preview</CardTitle>
            <CardDescription>As saved. Serve it from /robots.txt on your site.</CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="max-h-72 overflow-auto rounded-md bg-muted p-3 text-xs text-foreground">{robots}</pre>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>llms.txt preview</CardTitle>
            <CardDescription>As saved, from published content.</CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs text-foreground">{llms}</pre>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
