'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Loader2, Lock, Moon, RotateCcw, Save, Sun, SunMoon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { useOptionalTenant } from '@/lib/tenant-context';
import { themeApi, ThemeSaveError } from '@/lib/theme/api';
import {
  STARTER_THEME,
  THEME_BUTTONS,
  THEME_CARDS,
  THEME_DENSITIES,
  THEME_HEADERS,
  THEME_HEROES,
  THEME_RADII,
  applyPreset,
  fromStored,
  toStored,
  validateTheme,
  type ThemeForm,
} from '@/lib/theme/model';
import { useUnsavedGuard } from '@/lib/theme/use-unsaved-guard';
import { ChoiceCards, type Choice } from './choice-cards';
import { FontPicker } from './font-picker';
import { PaletteEditor } from './palette-editor';
import { PresetGallery } from './preset-gallery';
import { ThemePreview, type PreviewScheme } from './theme-preview';
import { buttonThumbs, cardThumbs, densityThumbs, headerThumbs, heroThumbs, radiusThumbs } from './thumbnails';

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace('-', ' ');

function choices<T extends string>(values: readonly T[], thumbs: Record<string, React.ReactNode>, hints: Partial<Record<T, string>> = {}): Choice<T>[] {
  return values.map((value) => ({ value, label: titleCase(value), thumb: thumbs[value], hint: hints[value] }));
}

const HEADER_HINTS = { inline: 'Logo left, menu right', centered: 'Logo centred, menu below', masthead: 'Large wordmark between rules', minimal: 'Wordmark and a menu button' } as const;
const HERO_HINTS = { split: 'Text and image side by side', 'full-bleed': 'Image behind the text', editorial: 'Large type over a captioned photo', statement: 'Oversized type, image secondary' } as const;
const CARD_HINTS = { flat: 'No frame', bordered: 'Thin outline', elevated: 'Soft shadow', overlay: 'Text over the image' } as const;

const MODES = [
  { value: 'light', label: 'Light', hint: 'Light colours by default', icon: Sun },
  { value: 'dark', label: 'Dark', hint: 'Dark colours by default', icon: Moon },
  { value: 'auto', label: 'Auto', hint: "Follows the visitor's device", icon: SunMoon },
] as const;

const sameTheme = (a: ThemeForm, b: ThemeForm) => JSON.stringify(toStored(a)) === JSON.stringify(toStored(b));

interface ThemeSettingsProps {
  /** False shows everything read-only (demo visitors, editors and viewers) */
  canEdit: boolean;
  readOnlyReason?: string | null;
}

export function ThemeSettings({ canEdit, readOnlyReason }: ThemeSettingsProps) {
  const tenant = useOptionalTenant();
  const environmentId = tenant?.currentEnvironment?.id;
  const envName = tenant?.currentEnvironment?.name ?? 'this environment';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [siteName, setSiteName] = useState('Your site');
  const [saved, setSaved] = useState<ThemeForm>(STARTER_THEME);
  const [form, setForm] = useState<ThemeForm>(STARTER_THEME);
  const [hasStoredTheme, setHasStoredTheme] = useState(false);
  const [scheme, setScheme] = useState<PreviewScheme>('light');
  const [submitted, setSubmitted] = useState(false);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [generalErrors, setGeneralErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const site = await themeApi.getSite();
      const next = fromStored(site.theme);
      setSiteName(typeof site.name === 'string' && site.name ? site.name : 'Your site');
      setHasStoredTheme(!!site.theme && Object.keys(site.theme).length > 0);
      setSaved(next);
      setForm(next);
      setScheme(next.mode === 'dark' ? 'dark' : 'light');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the site settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, environmentId]);

  const dirty = !sameTheme(form, saved);
  useUnsavedGuard(canEdit && dirty);

  const clientErrors = useMemo(() => (submitted ? validateTheme(form) : {}), [submitted, form]);
  const errors = { ...serverFields, ...clientErrors };

  const update = (patch: Partial<ThemeForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setServerFields({});
    setNotice(null);
    if (patch.mode === 'dark' || patch.mode === 'light') setScheme(patch.mode);
  };

  async function save() {
    setSubmitted(true);
    setGeneralErrors([]);
    setNotice(null);
    if (Object.keys(validateTheme(form)).length) {
      setGeneralErrors(['Some values need fixing before the theme can be saved.']);
      return;
    }
    setSaving(true);
    try {
      const site = await themeApi.saveTheme(form);
      const next = fromStored(site.theme ?? toStored(form));
      setSaved(next);
      setForm(next);
      setHasStoredTheme(true);
      setServerFields({});
      setSubmitted(false);
      setNotice(`Theme saved for ${envName}. Sites pick it up on their next render.`);
    } catch (e) {
      if (e instanceof ThemeSaveError) {
        setServerFields(e.errors.fields);
        setGeneralErrors(e.errors.general.length ? e.errors.general : Object.keys(e.errors.fields).length ? ['The API did not accept some values.'] : [e.message]);
      } else {
        setGeneralErrors([e instanceof Error ? e.message : 'Failed to save']);
      }
    } finally {
      setSaving(false);
    }
  }

  const disabled = !canEdit;

  if (loading) return <p className="text-muted-foreground">Loading…</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="text-3xl font-bold">Theme</h1>
          <p className="text-muted-foreground">
            Colours, fonts and layout for the site in <strong>{envName}</strong>. The starters turn these into their look; nothing on
            the site changes until you save.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" className="min-h-[44px] xl:hidden" asChild>
            <a href="#theme-preview-panel">
              <Eye className="mr-2 h-4 w-4" aria-hidden /> Jump to preview
            </a>
          </Button>
          {canEdit && dirty && (
            <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300" role="status">
              Unsaved changes
            </span>
          )}
          <Button type="button" variant="outline" className="min-h-[44px]" disabled={disabled} onClick={() => update(STARTER_THEME)}>
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden /> Reset to starter defaults
          </Button>
          {canEdit && (
            <Button type="button" className="min-h-[44px]" onClick={save} disabled={saving || !dirty && hasStoredTheme}>
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : <Save className="mr-2 h-4 w-4" aria-hidden />}
              Save theme
            </Button>
          )}
        </div>
      </div>

      {readOnlyReason && (
        <p className="flex items-center gap-2 rounded-md border bg-muted/50 p-3 text-sm text-muted-foreground">
          <Lock className="h-4 w-4 shrink-0" aria-hidden />
          {readOnlyReason}
        </p>
      )}
      {loadError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/40 p-3 text-sm text-destructive">
          {loadError}
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}
      {generalErrors.length > 0 && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <ul className="list-inside list-disc space-y-0.5">
            {generalErrors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-md border border-emerald-500/40 bg-emerald-500/5 p-3 text-sm text-emerald-800 dark:text-emerald-300">
          {notice}
        </p>
      )}
      {!hasStoredTheme && !loadError && (
        <p className="text-sm text-muted-foreground">No theme is set yet, so sites use their starter defaults (shown below). Pick a preset to begin.</p>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Start from a preset</CardTitle>
              <CardDescription>The demo sites&apos; themes. Choosing one fills every field below; adjust anything before saving.</CardDescription>
            </CardHeader>
            <CardContent>
              <PresetGallery disabled={disabled} onApply={(preset) => update(applyPreset(preset))} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Mode</CardTitle>
              <CardDescription>The colour scheme visitors see first. Starters that offer a switch still let visitors change it.</CardDescription>
            </CardHeader>
            <CardContent>
              <ChoiceCards
                name="mode"
                label="Mode"
                columns={3}
                value={form.mode}
                disabled={disabled}
                error={errors.mode}
                onChange={(mode) => update({ mode })}
                choices={MODES.map(({ value, label, hint, icon: Icon }) => ({
                  value,
                  label,
                  hint,
                  thumb: (
                    <span className="flex h-full items-center justify-center">
                      <Icon className="h-6 w-6" />
                    </span>
                  ),
                }))}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Colours</CardTitle>
              <CardDescription>
                One palette for each scheme. Each readable pair is checked against WCAG AA; <em>Fix</em> nudges a colour&apos;s lightness, keeping its
                hue, until it passes.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-8">
              <section aria-labelledby="palette-light" className="space-y-3">
                <h3 id="palette-light" className="flex items-center gap-2 font-semibold">
                  <Sun className="h-4 w-4" aria-hidden /> Light palette
                </h3>
                <PaletteEditor scheme="Light" path="colors" palette={form.colors} errors={errors} disabled={disabled} onChange={(colors) => update({ colors })} />
              </section>
              <section aria-labelledby="palette-dark" className="space-y-3 border-t pt-6">
                <h3 id="palette-dark" className="flex items-center gap-2 font-semibold">
                  <Moon className="h-4 w-4" aria-hidden /> Dark palette
                </h3>
                <PaletteEditor scheme="Dark" path="dark" palette={form.dark} errors={errors} disabled={disabled} onChange={(dark) => update({ dark })} />
              </section>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Fonts</CardTitle>
              <CardDescription>
                Open-source families the starters host themselves (no font services). Previews use the font when this device has it, otherwise a
                similar system face.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-6 md:grid-cols-2">
              <FontPicker name="heading" label="Heading font" value={form.fonts.heading} disabled={disabled} error={errors['fonts.heading']} onChange={(heading) => update({ fonts: { ...form.fonts, heading } })} />
              <FontPicker name="body" label="Body font" value={form.fonts.body} disabled={disabled} error={errors['fonts.body']} onChange={(body) => update({ fonts: { ...form.fonts, body } })} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Shape and layout</CardTitle>
              <CardDescription>Variants the starters switch between with CSS; the content stays the same.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <ChoiceCards name="radius" label="Corners" value={form.radius} disabled={disabled} error={errors.radius} onChange={(radius) => update({ radius })} choices={choices(THEME_RADII, radiusThumbs)} />
              <ChoiceCards name="header" label="Header" value={form.header} disabled={disabled} error={errors.header} onChange={(header) => update({ header })} choices={choices(THEME_HEADERS, headerThumbs, HEADER_HINTS)} />
              <ChoiceCards name="hero" label="Hero" value={form.hero} disabled={disabled} error={errors.hero} onChange={(hero) => update({ hero })} choices={choices(THEME_HEROES, heroThumbs, HERO_HINTS)} />
              <ChoiceCards name="cards" label="Cards" value={form.cards} disabled={disabled} error={errors.cards} onChange={(cards) => update({ cards })} choices={choices(THEME_CARDS, cardThumbs, CARD_HINTS)} />
              <ChoiceCards name="buttons" label="Buttons" value={form.buttons} disabled={disabled} error={errors.buttons} onChange={(buttons) => update({ buttons })} choices={choices(THEME_BUTTONS, buttonThumbs)} />
              <ChoiceCards name="density" label="Density" columns={3} value={form.density} disabled={disabled} error={errors.density} onChange={(density) => update({ density })} choices={choices(THEME_DENSITIES, densityThumbs)} />
            </CardContent>
          </Card>
        </div>

        <aside id="theme-preview-panel" className="min-w-0 scroll-mt-4" aria-label="Theme preview">
          <div className="space-y-3 xl:sticky xl:top-0">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Preview</h2>
              <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Preview colour scheme">
                {(['light', 'dark'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-label={`Preview ${s}`}
                    aria-pressed={scheme === s}
                    onClick={() => setScheme(s)}
                    className={cn(
                      'inline-flex min-h-[36px] items-center gap-1.5 rounded px-3 text-sm',
                      scheme === s ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {s === 'light' ? <Sun className="h-3.5 w-3.5" aria-hidden /> : <Moon className="h-3.5 w-3.5" aria-hidden />}
                    {titleCase(s)}
                  </button>
                ))}
              </div>
            </div>
            <ThemePreview theme={form} scheme={scheme} siteName={siteName} />
            <p className="text-xs text-muted-foreground">
              A sketch of the starters&apos; components with this theme. Each starter keeps its own details, and the demo bar keeps its own colours.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
