import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));

import DocsPage from '@/app/(dashboard)/content/docs/page';

const v = (label: string, over: object = {}) => ({ label, status: 'published', is_latest: false, indexable: false, published_at: null, created_at: '2026-12-01T00:00:00Z', ...over });
const p = (slug: string, path: string, parent: string | null, order: number, over: object = {}) => ({ id: `id-${slug}`, slug, page_slug: `doc-abc-${slug}`, path, parent, order, depth: path.split('/').length - 1, title: slug[0]!.toUpperCase() + slug.slice(1), status: 'published', has_unpublished_changes: false, access: { mode: 'public', tags: [] }, updated: '2026-12-01T00:00:00Z', ...over });

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function api(start: { workspaces: unknown[]; pages?: Record<string, unknown[]>; refuse?: Record<string, { status: number; body: object }> }) {
  const calls: Call[] = [];
  const state = { workspaces: start.workspaces };
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x');
    const path = decodeURIComponent(url.pathname.replace('/api/cms/admin/docs', ''));
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const refused = start.refuse?.[`${method} ${path}`];
      if (refused) return Response.json(refused.body, { status: refused.status });
      return Response.json({ data: {} }, { status: method === 'POST' ? 201 : 200 });
    }
    if (path === '/') return Response.json({ data: state.workspaces });
    const pages = /^\/([^/]+)\/versions\/([^/]+)\/pages\/$/.exec(path);
    if (pages) return Response.json({ data: { version: {}, pages: start.pages?.[`${pages[1]}/${pages[2]}`] ?? [] } });
    return Response.json({ message: 'nf' }, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  return { calls, state };
}

const WORLD = {
  workspaces: [{ key: 'api', name: 'API docs', url_pattern: '/docs/{workspace}/{version}/{path}', locales: null, latest: '2.0', maintainers: ['ed@example.com'], versions: [v('2.0', { is_latest: true, indexable: true }), v('3.0', { status: 'draft' }), v('1.0')] }],
  pages: {
    'api/2.0': [p('intro', 'intro', null, 0), p('guides', 'guides', null, 1), p('install', 'guides/install', 'guides', 0, { access: { mode: 'restricted', tags: ['members'] } }), p('upgrade', 'guides/upgrade', 'guides', 0, { status: 'draft' })],
    'api/3.0': [p('intro', 'intro', null, 0, { status: 'draft' })],
    'api/1.0': [],
  },
};

describe('Docs screen (spec 075)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('with nothing yet, offers to start', async () => {
    const { calls } = api({ workspaces: [] });
    render(<DocsPage />);
    expect(await screen.findByText('Start your documentation')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'API docs' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'POST', path: '/', body: { name: 'API docs', key: 'api-docs' } }]));
  });

  it('shows the latest version\'s tree, with links into the page editor', async () => {
    api(WORLD);
    render(<DocsPage />);
    const list = await screen.findByRole('list', { name: 'Pages of version 2.0' });
    expect(within(list).getAllByRole('listitem').map((li) => li.querySelector('code')!.textContent)).toEqual(['intro', 'guides', 'guides/install', 'guides/upgrade']);
    expect(within(list).getByRole('link', { name: 'Install' }).getAttribute('href')).toBe('/content/pages/*/doc-abc-install');
    expect(within(list).getByText('Members only')).toBeTruthy();
    expect(screen.getByText(/Published: the latest version/)).toBeTruthy();
    expect(screen.getByText('/docs/api/latest/…')).toBeTruthy();
    // The latest version cannot be archived or deleted from here
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete version…' })).toBeNull();
    expect((screen.getByLabelText('Maintainers') as HTMLInputElement).value).toBe('ed@example.com');
  });

  it('publishes a draft version and makes an older one the latest', async () => {
    const { calls } = api(WORLD);
    render(<DocsPage />);
    await screen.findByRole('list', { name: 'Pages of version 2.0' });
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '3.0' } });
    await screen.findByRole('list', { name: 'Pages of version 3.0' });
    fireEvent.click(screen.getByRole('button', { name: 'Publish version' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'PATCH', path: '/api/versions/3.0/', body: { status: 'published' } }]));
    expect(await screen.findByText('Version 3.0 is published. 2.0 is still the latest. 1 of its pages is still to be published.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '1.0' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Make latest' }));
    await waitFor(() => expect(calls[1]).toEqual({ method: 'POST', path: '/api/versions/1.0/make-latest/', body: undefined }));
  });

  it('creates a version as a copy, and refuses a label that cannot be one before asking the server', async () => {
    const { calls } = api(WORLD);
    render(<DocsPage />);
    await screen.findByRole('list', { name: 'Pages of version 2.0' });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'latest' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create version' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/always means the latest/);
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: '2.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create version' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/already a version 2.0/);
    expect(calls).toEqual([]);
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: '4.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create version' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'POST', path: '/api/versions/', body: { label: '4.0', copy_from: 'latest' } }]));
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: '5.0' } });
    fireEvent.change(screen.getByLabelText('Start from'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create version' }));
    await waitFor(() => expect(calls[1]).toEqual({ method: 'POST', path: '/api/versions/', body: { label: '5.0', copy_from: null } }));
  });

  it('adds, moves and deletes pages', async () => {
    const { calls } = api(WORLD);
    render(<DocsPage />);
    await screen.findByRole('list', { name: 'Pages of version 2.0' });
    fireEvent.change(screen.getByLabelText('New page'), { target: { value: 'Getting started' } });
    fireEvent.change(screen.getByLabelText('Under'), { target: { value: 'guides' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'POST', path: '/api/versions/2.0/pages/', body: { title: 'Getting started', slug: 'getting-started', body: '', parent: 'guides' } }]));

    // Install and Upgrade share an order: moving one gives both a place of their own
    expect((screen.getByRole('button', { name: 'Move Install up' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Move Install down' }));
    await waitFor(() => expect(calls.slice(1)).toEqual([{ method: 'PATCH', path: '/api/versions/2.0/pages/install/', body: { order: 1 } }]));

    fireEvent.change(screen.getByLabelText('Parent of Upgrade'), { target: { value: '' } });
    await waitFor(() => expect(calls[2]).toEqual({ method: 'PATCH', path: '/api/versions/2.0/pages/upgrade/', body: { parent: null } }));
    // A page cannot be put under itself or what is below it
    expect(within(screen.getByLabelText('Parent of Guides')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Top level', 'Under intro']);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Intro' }));
    expect(calls).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls[3]).toEqual({ method: 'DELETE', path: '/api/versions/2.0/pages/intro/', body: undefined }));
  });

  it('after a copy, says how many pages are still drafts and publishes them, one or all', async () => {
    const { calls } = api(WORLD);
    render(<DocsPage />);
    await screen.findByRole('list', { name: 'Pages of version 2.0' });
    // One draft among the latest version's four
    expect(screen.getByTestId('docs-waiting').textContent).toMatch(/1 of 4 pages has text that is not published\. The site shows only what is published/);
    fireEvent.click(screen.getByRole('button', { name: 'Publish Upgrade' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'PATCH', path: '/api/versions/2.0/pages/upgrade/', body: { status: 'published' } }]));
    expect(screen.queryByRole('button', { name: 'Publish Intro' })).toBeNull();
    fireEvent.click(within(screen.getByTestId('docs-waiting')).getByRole('button', { name: 'Publish it' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(await screen.findByText('1 page was published.')).toBeTruthy();
  });

  it('an archived version shows its pages and no way to change them', async () => {
    api({ workspaces: [{ ...WORLD.workspaces[0], versions: [v('2.0', { is_latest: true }), v('0.9', { status: 'archived' })] }], pages: { 'api/2.0': [], 'api/0.9': [p('intro', 'intro', null, 0)] } });
    render(<DocsPage />);
    await screen.findByText('This version has no pages yet.');
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '0.9' } });
    await screen.findByRole('list', { name: 'Pages of version 0.9' });
    expect(screen.getByText(/pages cannot be changed/)).toBeTruthy();
    for (const name of ['Delete Intro', 'Move Intro up', 'Add page']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByLabelText('New page')).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to draft' })).toBeTruthy();
  });

  it('says what the server said when it refuses, and changes nothing', async () => {
    const { calls } = api({ ...WORLD, refuse: { 'POST /api/versions/': { status: 403, body: { message: "Only this workspace's maintainers and Admins can change its versions" } }, 'PATCH /api/': { status: 422, body: { message: 'Validation failed', errors: { maintainers: ['Not a member who can edit content here: x@example.com'] } } } } });
    render(<DocsPage />);
    await screen.findByRole('list', { name: 'Pages of version 2.0' });
    fireEvent.change(screen.getByLabelText('Label'), { target: { value: '4.0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create version' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/maintainers and Admins/);
    expect((screen.getByLabelText('Label') as HTMLInputElement).value).toBe('4.0');
    fireEvent.change(screen.getByLabelText('Maintainers'), { target: { value: 'ed@example.com; x@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save maintainers' }));
    await waitFor(() => expect(calls[1]).toEqual({ method: 'PATCH', path: '/api/', body: { maintainers: ['ed@example.com', 'x@example.com'] } }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Not a member who can edit content here/);
  });

  it('deletes a draft version only after asking', async () => {
    const { calls } = api(WORLD);
    render(<DocsPage />);
    await screen.findByRole('list', { name: 'Pages of version 2.0' });
    fireEvent.change(screen.getByLabelText('Version'), { target: { value: '3.0' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Delete version…' }));
    expect(screen.getByText(/Its 1 page goes to the trash/)).toBeTruthy();
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete version' }));
    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', path: '/api/versions/3.0/', body: undefined }]));
  });
});
