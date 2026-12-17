'use client';

import { useId, useMemo, useState } from 'react';
import { AlertTriangle, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import {
  BANNER_TONES,
  MESSAGE_MAX,
  TITLE_MAX,
  isPathRule,
  normalizeBannerPath,
  pathsWithoutMatch,
  type BannerText,
  type BannerTone,
  type SiteBanner,
} from '@/lib/banners/model';
import { browserTimeZone, formatUtc, fromZonedInput, timeZones, toZonedInput } from '@/lib/banners/time';

export const PATH_SUGGESTIONS_ID = 'banner-path-suggestions';

const TONE_LABELS: Record<BannerTone, string> = {
  info: 'Info (theme colour)',
  success: 'Success (green)',
  warning: 'Warning (amber)',
  critical: 'Critical (red, announced to screen readers)',
};

const inputClass = 'min-h-[44px]';
const selectClass =
  'flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-sm text-destructive">
      {message}
    </p>
  );
}

function Hint({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p id={id} className="text-xs text-muted-foreground">
      {children}
    </p>
  );
}

interface PathListProps {
  label: string;
  addLabel: string;
  hint: string;
  paths: string[];
  error?: string;
  disabled: boolean;
  /** Warn about rules that match none of these (page-scoped banners) */
  knownPaths?: string[];
  onChange: (paths: string[]) => void;
}

function PathList({ label, addLabel, hint, paths, error, disabled, knownPaths, onChange }: PathListProps) {
  const id = useId();
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const unmatched = knownPaths ? pathsWithoutMatch(paths, knownPaths) : [];

  const add = () => {
    let value = draft.trim();
    if (!value) return;
    if (!value.startsWith('/')) value = `/${value}`;
    if (!value.endsWith('/*')) value = normalizeBannerPath(value);
    if (!isPathRule(value)) {
      setDraftError('A path starting with /, optionally ending in /* for a prefix (no spaces)');
      return;
    }
    if (!paths.includes(value)) onChange([...paths, value]);
    setDraft('');
    setDraftError(null);
  };

  return (
    <div className="space-y-2">
      <span className="text-sm font-medium" id={`${id}-label`}>
        {label}
      </span>
      {paths.length > 0 ? (
        <ul aria-labelledby={`${id}-label`} className="flex flex-wrap gap-2">
          {paths.map((p) => (
            <li key={p} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 pl-3 font-mono text-xs">
              {p}
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${p}`}
                onClick={() => onChange(paths.filter((x) => x !== p))}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">None yet.</p>
      )}
      <div className="flex gap-2">
        <label htmlFor={`${id}-add`} className="sr-only">
          {addLabel}
        </label>
        <Input
          id={`${id}-add`}
          className={cn(inputClass, 'font-mono')}
          placeholder="/shop or /blog/*"
          list={PATH_SUGGESTIONS_ID}
          value={draft}
          disabled={disabled}
          autoComplete="off"
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            setDraft(e.target.value);
            setDraftError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="outline" className="min-h-[44px] shrink-0" disabled={disabled || !draft.trim()} onClick={add} aria-label={addLabel === 'Add a path' ? 'Add path' : 'Add page to skip'}>
          <Plus className="mr-1 h-4 w-4" aria-hidden /> Add
        </Button>
      </div>
      <Hint id={`${id}-hint`}>{hint}</Hint>
      {draftError && <p className="text-sm text-destructive">{draftError}</p>}
      <FieldError id={`${id}-error`} message={error} />
      {unmatched.length > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-2 text-sm text-amber-900 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <ul>
            {unmatched.map((p) => (
              <li key={p}>&quot;{p}&quot; matches no page the site lists (sitemap and menus). Check the spelling, or ignore this for pages that aren&apos;t listed.</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

interface BannerEditorProps {
  banner: SiteBanner;
  errors: Record<string, string>;
  disabled: boolean;
  /** New banners' ids can change; a saved banner's id is fixed (dismissals are remembered by it). */
  idEditable: boolean;
  locales: string[];
  defaultLocale: string | null;
  knownPaths: string[];
  onChange: (patch: Partial<SiteBanner>) => void;
  onIdChange: (id: string) => void;
}

export function BannerEditor({ banner, errors, disabled, idEditable, locales, defaultLocale, knownPaths, onChange, onIdChange }: BannerEditorProps) {
  const id = useId();
  const f = (name: string) => `${id}-${name}`;
  const zones = useMemo(() => timeZones(), []);
  const tz = banner.timezone || browserTimeZone();
  const zoneOptions = zones.includes(tz) ? zones : [tz, ...zones];
  const link = banner.link ?? { label: '', url: '' };
  const paths = banner.paths ?? [];
  const excludes = banner.exclude_paths ?? [];
  const allLocales = !banner.locales || banner.locales.length === 0;
  const localeOptions = [...new Set([...locales, ...(banner.locales ?? [])])];
  const translatable = locales.filter((l) => l !== defaultLocale);

  const invalid = (name: string) => (errors[name] ? { 'aria-invalid': true as const, 'aria-describedby': f(`${name}-error`) } : {});

  const setTime = (key: 'starts_at' | 'ends_at', value: string) => {
    onChange({ [key]: value ? fromZonedInput(value, tz) : null, timezone: banner.timezone || tz });
  };

  const setTranslation = (locale: string, patch: Partial<BannerText>) => {
    const all = { ...(banner.translations ?? {}) };
    all[locale] = { ...(all[locale] ?? {}), ...patch };
    onChange({ translations: all });
  };

  const timeField = (key: 'starts_at' | 'ends_at', label: string, hint: string) => {
    const value = banner[key];
    return (
      <div className="space-y-1.5">
        <label htmlFor={f(key)} className="text-sm font-medium">
          {label}
        </label>
        <div className="flex gap-2">
          <Input
            id={f(key)}
            type="datetime-local"
            className={inputClass}
            value={toZonedInput(value, tz)}
            disabled={disabled}
            onChange={(e) => setTime(key, e.target.value)}
            {...invalid(key)}
          />
          {value && (
            <Button type="button" variant="ghost" className="min-h-[44px] shrink-0" disabled={disabled} onClick={() => setTime(key, '')} aria-label={`Clear ${label.toLowerCase()}`}>
              Clear
            </Button>
          )}
        </div>
        <Hint>{value ? `Stored as ${formatUtc(value)}` : hint}</Hint>
        <FieldError id={f(`${key}-error`)} message={errors[key]} />
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <section aria-labelledby={f('h-content')} className="space-y-4">
        <h3 id={f('h-content')} className="font-semibold">
          Content
        </h3>
        <div className="space-y-1.5">
          <label htmlFor={f('title')} className="text-sm font-medium">
            Title
          </label>
          <Input
            id={f('title')}
            className={inputClass}
            value={banner.title ?? ''}
            maxLength={TITLE_MAX + 20}
            disabled={disabled}
            onChange={(e) => onChange({ title: e.target.value })}
            {...invalid('title')}
          />
          <Hint>Optional short lead-in, shown in bold; also the label of the collapsed bar. Up to {TITLE_MAX} characters.</Hint>
          <FieldError id={f('title-error')} message={errors.title} />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor={f('message')} className="text-sm font-medium">
              Message
            </label>
            <span className={cn('text-xs tabular-nums', banner.message.length > MESSAGE_MAX ? 'font-semibold text-destructive' : 'text-muted-foreground')} aria-live="polite">
              {banner.message.length} / {MESSAGE_MAX}
            </span>
          </div>
          <textarea
            id={f('message')}
            rows={3}
            value={banner.message}
            disabled={disabled}
            onChange={(e) => onChange({ message: e.target.value })}
            className="flex min-h-[88px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
            {...(errors.message ? { 'aria-invalid': true } : {})}
            aria-describedby={[f('message-hint'), errors.message ? f('message-error') : ''].filter(Boolean).join(' ')}
          />
          <Hint id={f('message-hint')}>
            Plain text. <code>**bold**</code> and <code>[link text](/path)</code> work; links must be site paths or https:// URLs.
          </Hint>
          <FieldError id={f('message-error')} message={errors.message} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor={f('link-label')} className="text-sm font-medium">
              Link text
            </label>
            <Input
              id={f('link-label')}
              className={inputClass}
              value={link.label}
              disabled={disabled}
              onChange={(e) => onChange({ link: { ...link, label: e.target.value } })}
              {...invalid('link.label')}
            />
            <FieldError id={f('link.label-error')} message={errors['link.label']} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={f('link-url')} className="text-sm font-medium">
              Link URL
            </label>
            <Input
              id={f('link-url')}
              type="url"
              inputMode="url"
              className={inputClass}
              placeholder="/reservations or https://…"
              value={link.url}
              disabled={disabled}
              onChange={(e) => onChange({ link: { ...link, url: e.target.value } })}
              {...invalid('link.url')}
            />
            <FieldError id={f('link.url-error')} message={errors['link.url']} />
          </div>
        </div>
        <Hint>Optional call to action after the message. Leave both empty for none.</Hint>

        <div className="space-y-1.5">
          <label htmlFor={f('tone')} className="text-sm font-medium">
            Tone
          </label>
          <select id={f('tone')} className={selectClass} value={banner.tone} disabled={disabled} onChange={(e) => onChange({ tone: e.target.value as BannerTone })}>
            {BANNER_TONES.map((t) => (
              <option key={t} value={t}>
                {TONE_LABELS[t]}
              </option>
            ))}
          </select>
          <Hint>Colours come from the site theme and are adjusted to keep the text readable (WCAG AA).</Hint>
        </div>
      </section>

      <section aria-labelledby={f('h-when')} className="space-y-4 border-t pt-6">
        <h3 id={f('h-when')} className="font-semibold">
          When
        </h3>
        <div className="space-y-1.5">
          <label htmlFor={f('tz')} className="text-sm font-medium">
            Time zone
          </label>
          <select id={f('tz')} className={selectClass} value={tz} disabled={disabled} onChange={(e) => onChange({ timezone: e.target.value })} {...invalid('timezone')}>
            {zoneOptions.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <Hint>The times below are in this zone. Changing it keeps the same moments and shows them in the new zone.</Hint>
          <FieldError id={f('timezone-error')} message={errors.timezone} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {timeField('starts_at', 'Starts', 'Empty: shows from when you save.')}
          {timeField('ends_at', 'Ends', 'Empty: shows until you remove it.')}
        </div>
      </section>

      <section aria-labelledby={f('h-where')} className="space-y-4 border-t pt-6">
        <h3 id={f('h-where')} className="font-semibold">
          Where
        </h3>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Shows on</legend>
          <div className="flex flex-wrap gap-4">
            {(
              [
                ['site', 'Whole site'],
                ['pages', 'Chosen pages'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="inline-flex min-h-[44px] items-center gap-2 text-sm">
                <input type="radio" name={f('scope')} value={value} checked={banner.scope === value} disabled={disabled} onChange={() => onChange({ scope: value })} className="h-4 w-4" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {banner.scope === 'pages' ? (
          <PathList
            label="Pages"
            addLabel="Add a path"
            hint="Exact paths (/shop) or prefixes (/blog/* covers /blog and everything under it). Up to 50."
            paths={paths}
            error={errors.paths}
            disabled={disabled}
            knownPaths={knownPaths}
            onChange={(next) => onChange({ paths: next })}
          />
        ) : (
          <PathList
            label="Skip these pages"
            addLabel="Add a page to skip"
            hint="Optional: pages where the site-wide banner doesn't show, e.g. /checkout."
            paths={excludes}
            error={errors.exclude_paths}
            disabled={disabled}
            onChange={(next) => onChange({ exclude_paths: next })}
          />
        )}

        {localeOptions.length > 1 && (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Locales</legend>
            <div className="flex flex-wrap gap-x-4">
              <label className="inline-flex min-h-[44px] items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={allLocales}
                  disabled={disabled}
                  onChange={(e) => onChange({ locales: e.target.checked ? null : [defaultLocale ?? localeOptions[0]] })}
                />
                All locales
              </label>
              {!allLocales &&
                localeOptions.map((l) => (
                  <label key={l} className="inline-flex min-h-[44px] items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4"
                      checked={banner.locales!.includes(l)}
                      disabled={disabled}
                      onChange={(e) => {
                        const next = e.target.checked ? [...banner.locales!, l] : banner.locales!.filter((x) => x !== l);
                        onChange({ locales: next.length ? next : null });
                      }}
                    />
                    {l}
                  </label>
                ))}
            </div>
            <Hint>Show it only in some languages of the site; with all locales it shows everywhere.</Hint>
          </fieldset>
        )}
      </section>

      <section aria-labelledby={f('h-behaviour')} className="space-y-3 border-t pt-6">
        <h3 id={f('h-behaviour')} className="font-semibold">
          Visitors
        </h3>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={banner.dismissible === true} disabled={disabled} onChange={(e) => onChange({ dismissible: e.target.checked })} />
          Visitors can dismiss it
        </label>
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={banner.collapsible === true} disabled={disabled} onChange={(e) => onChange({ collapsible: e.target.checked })} />
          Visitors can collapse it
        </label>
        <Hint>
          Remembered in the visitor&apos;s browser for this banner; editing the banner shows it again. Critical banners are usually neither, so they always
          show in full.
        </Hint>
        {banner.tone === 'critical' && (banner.dismissible || banner.collapsible) && (
          <p role="status" className="text-sm text-amber-800 dark:text-amber-300">
            This critical banner can be {banner.dismissible && banner.collapsible ? 'dismissed and collapsed' : banner.dismissible ? 'dismissed' : 'collapsed'}. Turn that off if
            every visitor must read it.
          </p>
        )}
      </section>

      {translatable.length > 0 && (
        <section aria-labelledby={f('h-tr')} className="space-y-3 border-t pt-6">
          <h3 id={f('h-tr')} className="font-semibold">
            Translations
          </h3>
          <Hint>Optional text for other locales; anything left empty uses the text above.</Hint>
          {translatable.map((l) => {
            const t = banner.translations?.[l] ?? {};
            return (
              <details key={l} className="rounded-md border p-3" open={!!(t.message || t.title)}>
                <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-medium">{l}</summary>
                <div className="space-y-3 pt-2">
                  <div className="space-y-1.5">
                    <label htmlFor={f(`tr-${l}-title`)} className="text-sm font-medium">
                      {l} title
                    </label>
                    <Input id={f(`tr-${l}-title`)} className={inputClass} value={t.title ?? ''} disabled={disabled} onChange={(e) => setTranslation(l, { title: e.target.value })} />
                    <FieldError id={f(`tr-${l}-title-error`)} message={errors[`translations.${l}.title`]} />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor={f(`tr-${l}-message`)} className="text-sm font-medium">
                      {l} message
                    </label>
                    <textarea
                      id={f(`tr-${l}-message`)}
                      rows={2}
                      value={t.message ?? ''}
                      disabled={disabled}
                      onChange={(e) => setTranslation(l, { message: e.target.value })}
                      className="flex min-h-[66px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <FieldError id={f(`tr-${l}-message-error`)} message={errors[`translations.${l}.message`]} />
                  </div>
                </div>
              </details>
            );
          })}
        </section>
      )}

      <section aria-labelledby={f('h-id')} className="space-y-1.5 border-t pt-6">
        <h3 id={f('h-id')} className="sr-only">
          Identifier
        </h3>
        <label htmlFor={f('id')} className="text-sm font-medium">
          Id
        </label>
        <Input
          id={f('id')}
          className={cn(inputClass, 'font-mono')}
          value={banner.id}
          readOnly={!idEditable}
          disabled={disabled}
          onChange={(e) => onIdChange(e.target.value)}
          {...invalid('id')}
        />
        <Hint>
          {idEditable
            ? 'Made from the title or message; lowercase letters, numbers and hyphens. Fixed once saved: visitors’ dismissals are remembered by it.'
            : 'Fixed once saved: visitors’ dismissals are remembered by it. Duplicate the banner to start over with a new id.'}
        </Hint>
        <FieldError id={f('id-error')} message={errors.id} />
      </section>
    </div>
  );
}
