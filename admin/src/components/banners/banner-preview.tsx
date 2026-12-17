'use client';

import { useEffect, useMemo, useState } from 'react';
import { Monitor, Moon, Smartphone, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';
import { bannerLabel, collapsedLabel, messageParts, type BannerTone, type SiteBanner } from '@/lib/banners/model';
import { bannerTokens, previewPalettes } from '@/lib/banners/tokens';
import type { SiteTheme } from '@/lib/theme/model';

export type PreviewScheme = 'light' | 'dark';
export type PreviewWidth = 'desktop' | 'phone';

const svgProps = {
  viewBox: '0 0 24 24',
  width: 20,
  height: 20,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

/** The starters' tone icons (same paths). */
function ToneIcon({ tone }: { tone: BannerTone }) {
  switch (tone) {
    case 'success':
      return (
        <svg {...svgProps}>
          <circle cx="12" cy="12" r="10" />
          <path d="m8 12 3 3 5-6" />
        </svg>
      );
    case 'warning':
      return (
        <svg {...svgProps}>
          <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      );
    case 'critical':
      return (
        <svg {...svgProps}>
          <path d="M7.9 2h8.2L22 7.9v8.2L16.1 22H7.9L2 16.1V7.9z" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
      );
    default:
      return (
        <svg {...svgProps}>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      );
  }
}

function Message({ message }: { message: string }) {
  return (
    <>
      {messageParts(message).map((part, i) =>
        part.type === 'bold' ? (
          <strong key={i}>{part.text}</strong>
        ) : part.type === 'link' ? (
          // Links don't navigate away from the editor
          <a key={i} href={part.url} onClick={(e) => e.preventDefault()} className="font-semibold underline underline-offset-2">
            {part.text}
          </a>
        ) : (
          <span key={i}>{part.text}</span>
        )
      )}
    </>
  );
}

interface BannerPreviewProps {
  banner: SiteBanner;
  theme: SiteTheme | null | undefined;
  siteName: string;
  /** Which locale's text to show (null: the default text). */
  locale?: string | null;
}

/**
 * A live preview of one banner as the starters render it (spec 061): the site's theme colours for the tone,
 * light or dark, desktop or phone width, with working collapse and dismiss buttons.
 */
export function BannerPreview({ banner, theme, siteName, locale }: BannerPreviewProps) {
  const [scheme, setScheme] = useState<PreviewScheme>(theme?.mode === 'dark' ? 'dark' : 'light');
  const [width, setWidth] = useState<PreviewWidth>('desktop');
  const [collapsed, setCollapsed] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  // A different banner starts expanded and visible
  useEffect(() => {
    setCollapsed(false);
    setDismissed(false);
  }, [banner.id]);
  useEffect(() => {
    if (!banner.collapsible) setCollapsed(false);
    if (!banner.dismissible) setDismissed(false);
  }, [banner.collapsible, banner.dismissible]);

  const palettes = useMemo(() => previewPalettes(theme), [theme]);
  const palette = palettes[scheme];
  const colours = bannerTokens(palette)[banner.tone] ?? bannerTokens(palette).info;

  const tr = locale ? banner.translations?.[locale] ?? {} : {};
  const title = ((tr.title !== undefined && tr.title !== null && tr.title.trim() ? tr.title : banner.title) ?? '').trim() || null;
  const message = (tr.message && tr.message.trim()) || banner.message;
  const link = tr.link && tr.link.label && tr.link.url ? tr.link : banner.link && banner.link.label && banner.link.url ? banner.link : null;
  const shown = { tone: banner.tone, title, message };
  const name = title ?? collapsedLabel(shown, 6);
  const phone = width === 'phone';

  const toggleButton = (
    label: string,
    pressed: boolean,
    onClick: () => void,
    icon: React.ReactNode,
    text: string
  ) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-[44px] items-center gap-1.5 rounded px-3 text-sm',
        pressed ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
      )}
    >
      {icon}
      {text}
    </button>
  );

  return (
    <section aria-label="Banner preview" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Preview</h2>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Preview colour scheme">
            {toggleButton('Preview light', scheme === 'light', () => setScheme('light'), <Sun className="h-3.5 w-3.5" aria-hidden />, 'Light')}
            {toggleButton('Preview dark', scheme === 'dark', () => setScheme('dark'), <Moon className="h-3.5 w-3.5" aria-hidden />, 'Dark')}
          </div>
          <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Preview width">
            {toggleButton('Desktop width', width === 'desktop', () => setWidth('desktop'), <Monitor className="h-3.5 w-3.5" aria-hidden />, 'Desktop')}
            {toggleButton('Phone width', width === 'phone', () => setWidth('phone'), <Smartphone className="h-3.5 w-3.5" aria-hidden />, 'Phone')}
          </div>
        </div>
      </div>

      <div
        data-testid="banner-preview-frame"
        data-width={width}
        className={cn('mx-auto overflow-hidden rounded-lg border shadow-sm transition-[max-width]', phone ? 'max-w-[375px]' : 'max-w-full')}
        style={{ background: palette.background, color: palette.text }}
      >
        {dismissed ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs" style={{ background: palette.surface, color: palette.muted }}>
            <span>Dismissed: visitors who close it don&apos;t see it again until it is edited.</span>
            <button type="button" className="min-h-[44px] rounded px-2 font-medium underline" style={{ color: palette.text }} onClick={() => setDismissed(false)}>
              Show it again
            </button>
          </div>
        ) : (
          <section
            role="region"
            aria-label={bannerLabel(shown)}
            data-tone={banner.tone}
            data-bg={colours.bg}
            data-fg={colours.fg}
            style={{ background: colours.bg, color: colours.fg, borderBottom: `1px solid ${colours.accent}66` }}
            className="text-[0.9375rem] leading-[1.45]"
          >
            <div className={cn('flex min-h-[44px] gap-3', phone ? 'items-start px-3 py-1.5' : 'items-center px-4 py-1.5', collapsed && 'items-center py-0')}>
              <span className={cn('inline-flex flex-none', phone && !collapsed && 'pt-2')} style={{ color: colours.accent }}>
                <ToneIcon tone={banner.tone} />
              </span>
              {collapsed ? (
                <p data-testid="banner-collapsed-label" className="m-0 min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap font-semibold">
                  {collapsedLabel(shown)}
                </p>
              ) : (
                <div className={cn('min-w-0 flex-1', phone ? 'block' : 'flex flex-wrap items-center gap-x-4')}>
                  <p className="m-0 py-1 [overflow-wrap:anywhere]" role={banner.tone === 'critical' ? 'alert' : undefined}>
                    {title && <strong>{title} </strong>}
                    <Message message={message} />
                  </p>
                  {link && (
                    <a href={link.url} onClick={(e) => e.preventDefault()} className="inline-flex min-h-[44px] items-center whitespace-nowrap font-semibold underline underline-offset-2">
                      {link.label}
                    </a>
                  )}
                </div>
              )}
              {(banner.collapsible || banner.dismissible) && (
                <div className="ml-auto flex flex-none gap-1">
                  {banner.collapsible && (
                    <button
                      type="button"
                      aria-expanded={!collapsed}
                      aria-label={`${collapsed ? 'Expand' : 'Collapse'}: ${name}`}
                      onClick={() => setCollapsed((c) => !c)}
                      className="inline-flex h-11 w-11 items-center justify-center rounded hover:bg-black/10"
                    >
                      <svg {...svgProps} style={{ transform: collapsed ? 'rotate(180deg)' : undefined }}>
                        <path d="m6 15 6-6 6 6" />
                      </svg>
                    </button>
                  )}
                  {banner.dismissible && (
                    <button
                      type="button"
                      aria-label={`Dismiss: ${name}`}
                      onClick={() => setDismissed(true)}
                      className="inline-flex h-11 w-11 items-center justify-center rounded hover:bg-black/10"
                    >
                      <svg {...svgProps}>
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>
        )}
        {/* A sketch of the page underneath, so the banner sits where it will on the site */}
        <div aria-hidden className="space-y-3 p-4">
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: palette.border }}>
            <span className="font-semibold">{siteName}</span>
            <span className="flex gap-3 text-xs" style={{ color: palette.muted }}>
              <span>Home</span>
              <span>About</span>
              {!phone && <span>Contact</span>}
            </span>
          </div>
          <div className="h-3 w-2/3 rounded" style={{ background: palette.surface }} />
          <div className="h-3 w-1/2 rounded" style={{ background: palette.surface }} />
          <div className="h-8 w-28 rounded" style={{ background: palette.primary }} />
        </div>
      </div>
    </section>
  );
}
