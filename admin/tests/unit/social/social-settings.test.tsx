import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { SocialSettings } from '@/components/social/social-settings';
import { socialAccess, SOCIAL_ROLE_READ_ONLY, SOCIAL_VISITOR_READ_ONLY } from '@/lib/social/access';
import { mockFetch, bodyOf } from '../forms/helpers';

const SITE = '/api/cms/admin/seo/site/';

const stored = {
  name: 'Harbor Table',
  base_url: 'https://harbor.example',
  banners: [{ id: 'closed-mondays', message: 'Closed Mondays' }],
  theme: { mode: 'light' },
  social: [
    { network: 'instagram', url: 'https://instagram.com/harbortable', handle: '@harbortable' },
    { network: 'email', url: 'mailto:hello@harbor.example', label: 'Write to us' },
  ],
  sharing: { networks: ['x', 'email'], enabled_on: ['posts'], via: '@harbortable' },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function renderLoaded(props: Partial<React.ComponentProps<typeof SocialSettings>> = {}) {
  render(<SocialSettings canEdit {...props} />);
  await screen.findByRole('heading', { name: 'Social', level: 1 });
  await waitFor(() => expect(screen.queryByText(/loading/i)).toBeNull());
}

const profiles = () => within(screen.getByRole('list', { name: 'Social profiles in display order' })).getAllByRole('listitem');
const save = () => screen.getByRole('button', { name: /^save social/i });
const putCall = (f: ReturnType<typeof mockFetch>) => f.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');
const footerPreview = () => screen.getByRole('list', { name: 'Footer links preview' });
const shareBarPreview = () => screen.getByRole('list', { name: 'Share buttons preview' });

describe('socialAccess', () => {
  it('lets editors and above edit; viewers and the demo visitor read only', () => {
    for (const role of ['EDITOR', 'ADMIN', 'OWNER']) expect(socialAccess({ role }).canEdit).toBe(true);
    expect(socialAccess({ role: 'VIEWER', isSuperAdmin: true }).canEdit).toBe(true);
    expect(socialAccess({ role: 'VIEWER' })).toEqual({ canEdit: false, reason: SOCIAL_ROLE_READ_ONLY });
    expect(socialAccess({ role: 'OWNER', isDemoVisitor: true })).toEqual({ canEdit: false, reason: SOCIAL_VISITOR_READ_ONLY });
  });
});

describe('SocialSettings', () => {
  it('renders the stored profiles, sharing options and preview', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded();

    const [first, second] = profiles();
    expect((within(first).getByLabelText('Network') as HTMLSelectElement).value).toBe('instagram');
    expect(within(first).getAllByRole('option')).toHaveLength(20);
    const url = within(first).getByLabelText('Profile URL') as HTMLInputElement;
    expect(url.value).toBe('https://instagram.com/harbortable');
    expect(url.type).toBe('url');
    const email = within(second).getByLabelText('Email address') as HTMLInputElement;
    expect(email.type).toBe('email');
    expect(email.value).toBe('hello@harbor.example');
    expect((within(first).getByLabelText(/label/i) as HTMLInputElement).placeholder).toBe('Instagram');

    expect(within(footerPreview()).getByText('Instagram')).toBeTruthy();
    expect(within(footerPreview()).getByText('Write to us')).toBeTruthy();
    expect(within(shareBarPreview()).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['X', 'Email', 'Copy link', 'Share…']);

    expect((screen.getByRole('checkbox', { name: 'X' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Reddit' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByRole('checkbox', { name: 'Blog posts' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Collection items' }) as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText(/via/i) as HTMLInputElement).value).toBe('@harbortable');
    expect(save().hasAttribute('disabled')).toBe(true);
  });

  it('fills the sharing defaults when nothing is stored', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: { name: 'Empty' } } });
    await renderLoaded();
    expect(screen.getByText(/no social profiles yet/i)).toBeTruthy();
    expect(within(shareBarPreview()).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'X',
      'LinkedIn',
      'Facebook',
      'Bluesky',
      'Email',
      'Copy link',
      'Share…',
    ]);
  });

  it('adds, reorders and removes profiles, and saves the whole site with only social and sharing changed', async () => {
    const fetch = mockFetch({ [`GET ${SITE}`]: { data: stored }, [`PUT ${SITE}`]: (_u: URL, init: RequestInit) => ({ data: JSON.parse(String(init.body)) }) });
    await renderLoaded();

    fireEvent.click(screen.getByRole('button', { name: /add profile/i }));
    const added = profiles()[2];
    fireEvent.change(within(added).getByLabelText('Network'), { target: { value: 'github' } });
    fireEvent.change(within(added).getByLabelText('Profile URL'), { target: { value: 'https://github.com/harbor' } });
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    fireEvent.click(within(profiles()[2]).getByRole('button', { name: /move github up/i }));
    expect((within(profiles()[1]).getByLabelText('Network') as HTMLSelectElement).value).toBe('github');
    fireEvent.click(within(profiles()[0]).getByRole('button', { name: /remove instagram/i }));
    expect(profiles()).toHaveLength(2);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Reddit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Email earlier' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Pages' }));

    fireEvent.click(save());
    await screen.findByText(/social settings saved/i);
    const body = bodyOf(putCall(fetch)!);
    expect(body).toEqual({
      ...stored,
      social: [
        { network: 'github', url: 'https://github.com/harbor' },
        { network: 'email', url: 'mailto:hello@harbor.example', label: 'Write to us' },
      ],
      sharing: { networks: ['email', 'x', 'reddit'], enabled_on: ['posts', 'pages'], via: '@harbortable' },
    });
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('shows URL problems inline and blocks the save', async () => {
    const fetch = mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded();
    const url = within(profiles()[0]).getByLabelText('Profile URL');
    fireEvent.change(url, { target: { value: 'https://facebook.com/harbor' } });
    expect(within(profiles()[0]).getByText('A Instagram link must be on instagram.com')).toBeTruthy();
    expect(url.getAttribute('aria-invalid')).toBe('true');

    fireEvent.click(save());
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(putCall(fetch)).toBeUndefined();
  });

  it('discards changes back to the saved state', async () => {
    mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded();
    fireEvent.click(within(profiles()[0]).getByRole('button', { name: /remove instagram/i }));
    expect(profiles()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /discard/i }));
    expect(profiles()).toHaveLength(2);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
  });

  it('shows the API 422 errors inline and in the summary', async () => {
    mockFetch({
      [`GET ${SITE}`]: { data: stored },
      [`PUT ${SITE}`]: () =>
        new Response(
          JSON.stringify({ error: 'Validation failed', details: { errors: { 'social.0.url': ['Profile URL rejected by the server'] } } }),
          { status: 422, headers: { 'Content-Type': 'application/json' } }
        ),
    });
    await renderLoaded();
    fireEvent.change(within(profiles()[0]).getByLabelText(/handle/i), { target: { value: '@harbor' } });
    fireEvent.click(save());
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Profile 1: Profile URL rejected by the server')).toBeTruthy();
    expect(within(profiles()[0]).getByText('Profile URL rejected by the server')).toBeTruthy();
  });

  it.each([
    ['viewer', SOCIAL_ROLE_READ_ONLY],
    ['demo visitor', SOCIAL_VISITOR_READ_ONLY],
  ])('is read-only for the %s', async (_who, reason) => {
    mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded({ canEdit: false, readOnlyReason: reason });
    expect(screen.getByText(reason)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^save social/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /discard/i })).toBeNull();
    expect((screen.getByRole('button', { name: /add profile/i }) as HTMLButtonElement).disabled).toBe(true);
    for (const input of within(profiles()[0]).getAllByRole('textbox')) expect((input as HTMLInputElement).disabled).toBe(true);
    expect((within(profiles()[0]).getByLabelText('Network') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: 'Reddit' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText(/via/i) as HTMLInputElement).disabled).toBe(true);
    expect(within(footerPreview()).getByText('Instagram')).toBeTruthy();
  });

  it('caps the list at 12 profiles', async () => {
    const twelve = Array.from({ length: 12 }, (_, i) => ({ network: 'other', url: `https://site${i}.example` }));
    mockFetch({ [`GET ${SITE}`]: { data: { ...stored, social: twelve } } });
    await renderLoaded();
    expect((screen.getByRole('button', { name: /add profile/i }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/maximum of 12/i)).toBeTruthy();
  });

  it('checks the via handle', async () => {
    const fetch = mockFetch({ [`GET ${SITE}`]: { data: stored } });
    await renderLoaded();
    fireEvent.change(screen.getByLabelText(/via/i), { target: { value: 'https://x.com/harbor' } });
    expect(screen.getByText(/An X handle/)).toBeTruthy();
    fireEvent.click(save());
    await screen.findByRole('alert');
    expect(putCall(fetch)).toBeUndefined();
  });
});
