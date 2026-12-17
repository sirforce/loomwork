import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ThemeSettings } from '@/components/theme/theme-settings';
import { themeAccess, VISITOR_READ_ONLY, ROLE_READ_ONLY } from '@/lib/theme/access';
import { STARTER_THEME, THEME_PRESETS } from '@/lib/theme/model';
import { contrastRatio } from '@/lib/theme/contrast';
import { mockFetch, bodyOf } from '../forms/helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SITE = '/api/cms/admin/seo/site/';
const stored = {
  name: 'Volta One',
  base_url: 'https://volta.example',
  navigation: { main: [{ label: 'Home', path: '/' }] },
  theme: { mode: 'light', colors: { primary: '#5B5BD6' }, fonts: { heading: 'sora', body: 'inter' }, header: 'centered' },
};

const hexInput = (scheme: 'Light' | 'Dark', label: string) => screen.getByLabelText(`${scheme} ${label} hex`) as HTMLInputElement;
const pair = (name: string) => screen.getByRole('group', { name });
const save = () => screen.getByRole('button', { name: /^save/i });

async function renderLoaded(props: Partial<React.ComponentProps<typeof ThemeSettings>> = {}) {
  render(<ThemeSettings canEdit {...props} />);
  await screen.findByRole('heading', { name: 'Theme' });
  await waitFor(() => expect(screen.queryByText(/loading/i)).toBeNull());
}

describe('themeAccess', () => {
  it('lets admins, owners and super admins edit', () => {
    expect(themeAccess({ role: 'ADMIN' }).canEdit).toBe(true);
    expect(themeAccess({ role: 'OWNER' }).canEdit).toBe(true);
    expect(themeAccess({ role: 'SUPER_ADMIN' }).canEdit).toBe(true);
    expect(themeAccess({ role: 'VIEWER', isSuperAdmin: true }).canEdit).toBe(true);
  });

  it('shows editors and viewers the theme read-only', () => {
    expect(themeAccess({ role: 'EDITOR' })).toEqual({ canEdit: false, reason: ROLE_READ_ONLY });
    expect(themeAccess({ role: 'VIEWER' })).toEqual({ canEdit: false, reason: ROLE_READ_ONLY });
  });

  it('never lets the demo visitor edit, whatever its role', () => {
    expect(themeAccess({ role: 'OWNER', isDemoVisitor: true })).toEqual({ canEdit: false, reason: VISITOR_READ_ONLY });
  });
});

describe('Settings → Theme', () => {
  it('loads the stored theme and fills the rest from the starter defaults', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded();
    expect(hexInput('Light', 'Primary').value).toBe('#5B5BD6');
    expect(hexInput('Light', 'Text').value).toBe(STARTER_THEME.colors.text);
    const heading = screen.getByRole('radiogroup', { name: 'Heading font' });
    expect((within(heading).getByRole('radio', { name: /Sora/ }) as HTMLInputElement).checked).toBe(true);
    const header = screen.getByRole('radiogroup', { name: 'Header' });
    expect((within(header).getByRole('radio', { name: /Centered/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByText(/unsaved changes/i)).toBeNull();
  });

  it('shows each font option in its own family', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: {} } });
    await renderLoaded();
    const body = screen.getByRole('radiogroup', { name: 'Body font' });
    const fraunces = within(body).getByText('Fraunces', { selector: '[data-font-sample]' });
    expect(fraunces.style.fontFamily).toContain('Fraunces');
  });

  it('applies a preset to every field and marks the form unsaved', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: {} } });
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: /Use the Editorial preset/ }));
    expect(hexInput('Light', 'Primary').value).toBe('#0F6E6E');
    expect(hexInput('Dark', 'Primary').value).toBe('#4FB3B3');
    const heading = screen.getByRole('radiogroup', { name: 'Heading font' });
    expect((within(heading).getByRole('radio', { name: /Playfair Display/ }) as HTMLInputElement).checked).toBe(true);
    const header = screen.getByRole('radiogroup', { name: 'Header' });
    expect((within(header).getByRole('radio', { name: /Masthead/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
  });

  it('flags a pair below AA and fixes it in one click', async () => {
    // A bright orange button that fails AA with white text (the shipped presets all pass)
    const volta = THEME_PRESETS.find((p) => p.id === 'volta')!.theme;
    mockFetch({ [`GET ${SITE}`]: { data: { theme: { ...volta, colors: { ...volta.colors, primary: '#F25C19' } } } } });
    await renderLoaded();
    const button = pair('Light: Button text on primary');
    expect(within(button).getByText(/below AA/i)).toBeTruthy();
    fireEvent.click(within(button).getByRole('button', { name: /fix/i }));
    const primary = hexInput('Light', 'Primary').value;
    expect(primary).not.toBe('#F25C19');
    expect(contrastRatio('#FFFFFF', primary)).toBeGreaterThanOrEqual(4.5);
    expect(within(pair('Light: Button text on primary')).getByText(/AA pass/i)).toBeTruthy();
    expect(within(pair('Light: Text on background')).getByText(/AA pass/i)).toBeTruthy();
  });

  it('updates the hex and the picker together', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: {} } });
    await renderLoaded();
    const picker = screen.getByLabelText('Light Accent colour') as HTMLInputElement;
    fireEvent.change(picker, { target: { value: '#123abc' } });
    expect(hexInput('Light', 'Accent').value).toBe('#123ABC');
    fireEvent.change(hexInput('Light', 'Accent'), { target: { value: '#00ff00' } });
    expect(picker.value).toBe('#00ff00');
  });

  it('validates like the API before saving and does not send an invalid theme', async () => {
    const f = mockFetch({ [`GET ${SITE}`]: { data: {} } });
    await renderLoaded();
    fireEvent.change(hexInput('Dark', 'Border'), { target: { value: '#12' } });
    fireEvent.click(save());
    expect(await screen.findByText('A #RRGGBB colour')).toBeTruthy();
    expect(hexInput('Dark', 'Border').getAttribute('aria-invalid')).toBe('true');
    expect(f.mock.calls.some((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')).toBe(false);
  });

  it('saves the theme into the current site settings without dropping other keys', async () => {
    let current: Record<string, unknown> = { ...stored };
    const f = mockFetch({
      [`GET ${SITE}`]: () => ({ data: current }),
      [`PUT ${SITE}`]: (_url: URL, init: RequestInit) => {
        current = JSON.parse(String(init.body));
        return { data: current };
      },
    });
    await renderLoaded();
    // Someone else changed the site name since the page loaded: the save keeps it
    current = { ...current, name: 'Volta Two' };
    fireEvent.click(screen.getByRole('button', { name: /Use the Nightlife preset/ }));
    fireEvent.click(save());
    expect(await screen.findByText(/theme saved/i)).toBeTruthy();
    const put = f.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT')!;
    const body = bodyOf(put);
    expect(body.name).toBe('Volta Two');
    expect(body.base_url).toBe('https://volta.example');
    expect(body.navigation).toEqual(stored.navigation);
    expect(body.theme).toEqual(THEME_PRESETS.find((p) => p.id === 'halcyon-hart')!.theme);
    expect(screen.queryByText(/unsaved changes/i)).toBeNull();
  });

  it('shows API validation errors inline', async () => {
    mockFetch({
      [`GET ${SITE}`]: { data: {} },
      [`PUT ${SITE}`]: () =>
        new Response(JSON.stringify({ status: 422, message: 'Validation failed', details: { errors: { 'theme.colors.muted': ['A #RRGGBB colour'], name: ['Too long'] } } }), {
          status: 422,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: /Use the Bold minimal preset/ }));
    fireEvent.click(save());
    expect(await screen.findByText('name: Too long')).toBeTruthy();
    expect(hexInput('Light', 'Muted').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
  });

  it('resets to the starter defaults', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded();
    fireEvent.click(screen.getByRole('button', { name: /reset to starter defaults/i }));
    expect(hexInput('Light', 'Primary').value).toBe(STARTER_THEME.colors.primary);
    const header = screen.getByRole('radiogroup', { name: 'Header' });
    expect((within(header).getByRole('radio', { name: /Inline/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
  });

  it('renders the preview with the theme, in light or dark', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: { theme: THEME_PRESETS.find((p) => p.id === 'wayfarer-journal')!.theme } } });
    await renderLoaded();
    const preview = screen.getByTestId('theme-preview');
    expect(preview.getAttribute('data-theme-header')).toBe('masthead');
    expect(preview.getAttribute('data-theme-hero')).toBe('editorial');
    expect(preview.style.getPropertyValue('--pv-primary')).toBe('#0F6E6E');
    fireEvent.click(screen.getByRole('button', { name: 'Preview dark' }));
    expect(preview.style.getPropertyValue('--pv-primary')).toBe('#4FB3B3');
    // Changing a variant shows straight away
    fireEvent.click(within(screen.getByRole('radiogroup', { name: 'Buttons' })).getByRole('radio', { name: /Pill/ }));
    expect(preview.getAttribute('data-theme-buttons')).toBe('pill');
  });

  it('warns before leaving with unsaved changes', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: {} } });
    await renderLoaded();
    const clean = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /Use the Fine dining preset/ }));
    const dirty = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  it('shows the theme read-only to the demo visitor', async () => {
    const f = mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded({ canEdit: false, readOnlyReason: VISITOR_READ_ONLY });
    expect(screen.getByText(VISITOR_READ_ONLY)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^save/i })).toBeNull();
    expect(hexInput('Light', 'Primary').disabled).toBe(true);
    expect((screen.getByRole('button', { name: /Use the Editorial preset/ }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: /reset to starter defaults/i }) as HTMLButtonElement).disabled).toBe(true);
    const radios = within(screen.getByRole('radiogroup', { name: 'Header' })).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.every((r) => r.disabled)).toBe(true);
    // The preview's light/dark toggle still works
    fireEvent.click(screen.getByRole('button', { name: 'Preview dark' }));
    expect(f.mock.calls.every((c) => ((c[1] as RequestInit | undefined)?.method ?? 'GET') === 'GET')).toBe(true);
  });
});
