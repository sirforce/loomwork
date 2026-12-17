'use client';

import type { CSSProperties } from 'react';
import { Menu } from 'lucide-react';
import { FONT_INFO, type ThemeForm } from '@/lib/theme/model';

export type PreviewScheme = 'light' | 'dark';

const RADIUS = { none: '0px', subtle: '4px', soft: '12px', round: '22px' } as const;
const SPACE = { compact: '12px', comfortable: '18px', spacious: '28px' } as const;

/** The CSS custom properties the preview reads, scoped to its own element. */
export function previewVars(theme: ThemeForm, scheme: PreviewScheme): Record<string, string> {
  const p = scheme === 'dark' ? theme.dark : theme.colors;
  return {
    '--pv-bg': p.background,
    '--pv-surface': p.surface,
    '--pv-text': p.text,
    '--pv-muted': p.muted,
    '--pv-primary': p.primary,
    '--pv-on-primary': p.on_primary,
    '--pv-accent': p.accent,
    '--pv-border': p.border,
    '--pv-radius': RADIUS[theme.radius] ?? RADIUS.soft,
    '--pv-space': SPACE[theme.density] ?? SPACE.comfortable,
    '--pv-heading': FONT_INFO[theme.fonts.heading]?.stack ?? 'sans-serif',
    '--pv-body': FONT_INFO[theme.fonts.body]?.stack ?? 'sans-serif',
  };
}

const v = (name: string) => `var(--pv-${name})`;

const photo = (seed: number): CSSProperties => ({
  background: `linear-gradient(${135 + seed * 40}deg, color-mix(in srgb, ${v('primary')} 70%, ${v('bg')}), color-mix(in srgb, ${v('accent')} 75%, ${v('bg')}))`,
});

function buttonStyle(theme: ThemeForm, kind: 'primary' | 'secondary'): CSSProperties {
  const radius = theme.buttons === 'pill' ? '999px' : theme.buttons === 'square' ? '0px' : `max(${v('radius')}, 6px)`;
  const outline = theme.buttons === 'outline' || kind === 'secondary';
  return {
    borderRadius: radius,
    padding: '8px 16px',
    fontFamily: v('body'),
    fontSize: 13,
    fontWeight: 600,
    border: `1.5px solid ${kind === 'primary' ? v('primary') : v('border')}`,
    background: outline ? 'transparent' : v('primary'),
    color: outline ? (kind === 'primary' ? v('primary') : v('text')) : v('on-primary'),
    minHeight: 36,
  };
}

function Header({ theme, name }: { theme: ThemeForm; name: string }) {
  const logo = (size: number) => (
    <span style={{ fontFamily: v('heading'), fontWeight: 700, fontSize: size, color: v('text'), letterSpacing: theme.header === 'masthead' ? '0.02em' : undefined }}>{name}</span>
  );
  const links = (
    <nav style={{ display: 'flex', gap: 14, fontSize: 12, color: v('muted') }} aria-label="Preview menu">
      <span style={{ color: v('primary'), fontWeight: 600 }}>Home</span>
      <span>Menu</span>
      <span>Journal</span>
      <span>Visit</span>
    </nav>
  );
  const bar: CSSProperties = { padding: `12px ${v('space')}`, borderBottom: `1px solid ${v('border')}` };
  switch (theme.header) {
    case 'centered':
      return (
        <header style={{ ...bar, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          {logo(20)}
          {links}
        </header>
      );
    case 'masthead':
      return (
        <header style={{ ...bar, textAlign: 'center' }}>
          <div style={{ borderTop: `2px solid ${v('text')}`, borderBottom: `1px solid ${v('text')}`, padding: '6px 0', marginBottom: 8 }}>{logo(30)}</div>
          <div style={{ display: 'flex', justifyContent: 'center' }}>{links}</div>
        </header>
      );
    case 'minimal':
      return (
        <header style={{ ...bar, display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: 'none' }}>
          {logo(18)}
          <span aria-hidden style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: v('text') }}>
            Menu <Menu size={16} />
          </span>
        </header>
      );
    default:
      return (
        <header style={{ ...bar, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          {logo(18)}
          {links}
        </header>
      );
  }
}

function Hero({ theme }: { theme: ThemeForm }) {
  const eyebrow = <p style={{ fontSize: 11, letterSpacing: '0.12em', textTransform: 'uppercase', color: v('accent'), margin: 0, fontWeight: 600 }}>New season</p>;
  const title = (size: number, color: string = v('text')) => (
    <h2 style={{ fontFamily: v('heading'), fontSize: size, lineHeight: 1.05, margin: 0, color, fontWeight: 700 }}>Made slowly, served warm</h2>
  );
  const lede = (color: string = v('muted')) => <p style={{ fontSize: 13, color, margin: 0, lineHeight: 1.5 }}>A short introduction that sets the tone for the whole site.</p>;
  const actions = (onImage = false) => (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <span style={buttonStyle(theme, 'primary')}>Book a table</span>
      {/* Over a photo the secondary button is white, as the starters draw it on their scrim */}
      <span style={{ ...buttonStyle(theme, 'secondary'), ...(onImage ? { color: '#ffffff', borderColor: 'rgb(255 255 255 / 0.7)' } : {}) }}>See the menu</span>
    </div>
  );
  const pad = v('space');
  const stack: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10 };
  switch (theme.hero) {
    case 'full-bleed':
      return (
        <section style={{ position: 'relative', minHeight: 190, ...photo(0), display: 'flex', alignItems: 'flex-end' }}>
          <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgb(0 0 0 / 0.65), rgb(0 0 0 / 0.05))' }} />
          <div style={{ position: 'relative', padding: pad, ...stack }}>
            {title(28, '#ffffff')}
            {lede('rgb(255 255 255 / 0.85)')}
            {actions(true)}
          </div>
        </section>
      );
    case 'editorial':
      return (
        <section style={{ padding: pad, ...stack }}>
          {eyebrow}
          {title(34)}
          <figure style={{ margin: 0 }}>
            <div style={{ height: 110, borderRadius: v('radius'), ...photo(1) }} />
            <figcaption style={{ fontSize: 11, color: v('muted'), marginTop: 6, fontStyle: 'italic' }}>The harbour at first light.</figcaption>
          </figure>
        </section>
      );
    case 'statement':
      return (
        <section style={{ padding: pad, ...stack }}>
          {title(42)}
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            {actions()}
            <div style={{ height: 44, width: 80, borderRadius: v('radius'), ...photo(2) }} />
          </div>
        </section>
      );
    default:
      return (
        <section style={{ padding: pad, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: pad, alignItems: 'center' }}>
          <div style={stack}>
            {eyebrow}
            {title(26)}
            {lede()}
            {actions()}
          </div>
          <div style={{ height: 150, borderRadius: v('radius'), ...photo(0) }} />
        </section>
      );
  }
}

function Cards({ theme }: { theme: ThemeForm }) {
  const items = ['Seasonal plates', 'The wine list', 'Private dining'];
  return (
    <section style={{ padding: `${theme.hero === 'full-bleed' ? v('space') : 0} ${v('space')} ${v('space')}`, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
      {items.map((title, i) => {
        const base: CSSProperties = { borderRadius: v('radius'), overflow: 'hidden', position: 'relative', color: v('text') };
        if (theme.cards === 'overlay') {
          return (
            <article key={title} style={{ ...base, minHeight: 110, ...photo(i), display: 'flex', alignItems: 'flex-end' }}>
              <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, rgb(0 0 0 / 0.7), transparent 70%)' }} />
              <h3 style={{ position: 'relative', margin: 0, padding: 10, color: '#fff', fontFamily: v('heading'), fontSize: 14 }}>{title}</h3>
            </article>
          );
        }
        const variant: CSSProperties =
          theme.cards === 'bordered'
            ? { border: `1px solid ${v('border')}`, background: v('surface') }
            : theme.cards === 'elevated'
              ? { background: v('surface'), boxShadow: '0 1px 2px rgb(0 0 0 / 0.08), 0 6px 18px rgb(0 0 0 / 0.12)' }
              : {};
        return (
          <article key={title} style={{ ...base, ...variant }}>
            <div style={{ height: 60, ...photo(i), borderRadius: theme.cards === 'flat' ? v('radius') : 0 }} />
            <div style={{ padding: theme.cards === 'flat' ? '8px 0' : 10 }}>
              <h3 style={{ margin: 0, fontFamily: v('heading'), fontSize: 14 }}>{title}</h3>
              <p style={{ margin: '4px 0 0', fontSize: 11, color: v('muted') }}>From the kitchen</p>
              <span style={{ display: 'inline-block', marginTop: 6, fontSize: 10, padding: '1px 6px', borderRadius: 999, background: `color-mix(in srgb, ${v('accent')} 18%, transparent)`, color: v('text') }}>
                Tag
              </span>
            </div>
          </article>
        );
      })}
    </section>
  );
}

function FormField({ theme }: { theme: ThemeForm }) {
  return (
    <section style={{ margin: `0 ${v('space')} ${v('space')}`, padding: v('space'), background: v('surface'), border: `1px solid ${v('border')}`, borderRadius: v('radius') }}>
      <h3 style={{ margin: '0 0 8px', fontFamily: v('heading'), fontSize: 16 }}>Join the newsletter</h3>
      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Email</span>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <span
          style={{ flex: '1 1 140px', minHeight: 36, display: 'flex', alignItems: 'center', padding: '0 10px', fontSize: 12, color: v('muted'), background: v('bg'), border: `1px solid ${v('border')}`, borderRadius: theme.radius === 'none' ? 0 : `min(${v('radius')}, 10px)` }}
        >
          you@example.com
        </span>
        <span style={buttonStyle(theme, 'primary')}>Subscribe</span>
      </div>
      <p style={{ margin: '6px 0 0', fontSize: 11, color: v('muted') }}>
        One email a month. <span style={{ color: v('primary'), textDecoration: 'underline' }}>Privacy</span>
      </p>
    </section>
  );
}

/** Sample components drawn in the chosen theme; nothing outside the preview is affected. */
export function ThemePreview({ theme, scheme, siteName }: { theme: ThemeForm; scheme: PreviewScheme; siteName: string }) {
  return (
    <div
      data-testid="theme-preview"
      data-theme-scheme={scheme}
      data-theme-header={theme.header}
      data-theme-hero={theme.hero}
      data-theme-cards={theme.cards}
      data-theme-buttons={theme.buttons}
      data-theme-density={theme.density}
      data-theme-radius={theme.radius}
      style={{ ...(previewVars(theme, scheme) as CSSProperties), background: v('bg'), color: v('text'), fontFamily: v('body'), colorScheme: scheme }}
      className="overflow-hidden rounded-lg border shadow-sm"
    >
      <Header theme={theme} name={siteName} />
      <Hero theme={theme} />
      <Cards theme={theme} />
      <FormField theme={theme} />
    </div>
  );
}
