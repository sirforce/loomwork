/**
 * Settings → Copy and sync (spec 078): the screen, with the server answered by hand.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

/** The few gestures these tests need, with the events the project's tests already use */
const userEvent = {
  setup: () => ({
    click: async (el: Element) => { fireEvent.click(el); },
    selectOptions: async (el: Element, wanted: string) => {
      const select = el as HTMLSelectElement;
      const option = [...select.options].find((o) => o.value === wanted || o.text === wanted)!;
      fireEvent.change(select, { target: { value: option.value } });
    },
    type: async (el: Element, text: string) => { fireEvent.change(el, { target: { value: (el as HTMLInputElement).value + text } }); },
    clear: async (el: Element) => { fireEvent.change(el, { target: { value: '' } }); },
  }),
};

const tenant = vi.hoisted(() => ({
  environments: [
    { id: 'dev', name: 'Development', slug: 'development', type: 'DEVELOPMENT', color: null, isDefault: true },
    { id: 'stg', name: 'Staging', slug: 'staging', type: 'STAGING', color: null, isDefault: false },
    { id: 'prod', name: 'Production', slug: 'production', type: 'PRODUCTION', color: null, isDefault: false },
  ],
}));
vi.mock('@/lib/tenant-context', () => ({
  useTenant: () => ({ environments: tenant.environments, currentEnvironment: tenant.environments[0] }),
  useOptionalTenant: () => ({ environments: tenant.environments, currentEnvironment: tenant.environments[0] }),
}));

import SyncPage from '../../../src/app/(dashboard)/settings/sync/page';

const thing = (key: string, kind: string, title: string, state: string, changed: string[] = []) => ({ key, kind, title, detail: `${kind} detail`, state, changed });
const comparison = (targetId: string, roles = { source: 'ADMIN', target: 'ADMIN' }) => ({
  things: [
    thing('page:1', 'page', 'Home', 'source_changed', ['en.fields.body']),
    thing('page:2', 'page', 'Pricing', 'only_source'),
    thing('page:3', 'page', 'Old offer', 'only_target'),
    thing('page:4', 'page', 'About', 'conflict', ['en.title']),
    thing('page:5', 'page', 'Contact', 'same'),
    thing('form:contact', 'form', 'Contact form', 'only_target'),
  ],
  counts: {}, last_synced_at: null, roles,
  environments: { source: { id: 'dev', name: 'Development', type: 'DEVELOPMENT' }, target: targetId === 'prod' ? { id: 'prod', name: 'Production', type: 'PRODUCTION' } : { id: 'stg', name: 'Staging', type: 'STAGING' } },
});
const report = (dry: boolean, over: object = {}) => ({
  dry_run: dry, arrive: 'keep', created: ['page:2'], updated: ['page:1'], unchanged: [], left: [], removed: [], kept: [], history: 2, schedules: { brought: 0, past: [] }, notes: 1,
  commerce: { price_changes: [{ product: 'Kettle', sku: 'KET-1', from: 40, to: 45, currency: 'USD' }], stock_kept: 1, new_variants: [], with_orders: [{ product: 'Kettle', skus: ['KET-1'] }] }, warnings: [],
  ...(!dry && { safety_backup: { id: 'b1', label: 'Before sync from Development', expires_at: '2027-02-01T00:00:00.000Z' } }), ...over,
});

describe('Copy and sync screen', () => {
  const sent: Array<Record<string, unknown>> = [];
  let roles = { source: 'ADMIN', target: 'ADMIN' };
  let refuseRun: null | { status: number; body: object } = null;

  beforeEach(() => {
    sent.length = 0;
    roles = { source: 'ADMIN', target: 'ADMIN' };
    refuseRun = null;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      sent.push(body);
      if (body.action === 'compare') return new Response(JSON.stringify({ data: comparison(body.target as string, roles) }), { status: 200 });
      if (body.action === 'run' && refuseRun) return new Response(JSON.stringify(refuseRun.body), { status: refuseRun.status });
      return new Response(JSON.stringify({ data: report(body.action === 'preview', { arrive: body.arrive }) }), { status: 200 });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const open = async (target = 'Staging') => {
    const user = userEvent.setup();
    render(<SyncPage />);
    await user.selectOptions(screen.getByLabelText('To'), target);
    await user.click(screen.getByRole('button', { name: 'Compare' }));
    await screen.findByText(`Development compared with ${target}`);
    return user;
  };

  it('starts from the environment you are in, to the next one, and compares them', async () => {
    render(<SyncPage />);
    expect((screen.getByLabelText('From') as HTMLSelectElement).value).toBe('dev');
    expect((screen.getByLabelText('To') as HTMLSelectElement).value).toBe('stg');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Compare' }));
    await screen.findByText('Development compared with Staging');
    expect(sent[0]).toEqual({ action: 'compare', source: 'dev', target: 'stg' });
    // Differences are shown in words, what is the same is hidden until asked for
    expect(screen.getByText('Changed in Development')).toBeTruthy();
    expect(screen.getByText('Not in Staging yet')).toBeTruthy();
    expect(screen.getAllByText('Only in Staging')).toHaveLength(2);
    expect(screen.getByText('Changed in both')).toBeTruthy();
    expect(screen.getByText(/differs in body \(en\)/)).toBeTruthy();
    expect(screen.queryByText('Contact')).toBeNull();
  });

  it('ticks what is new or changed in the source; removals and conflicts wait for a person', async () => {
    await open();
    expect((screen.getByLabelText('Bring Home') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Bring Pricing') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Remove Old offer from Staging') as HTMLInputElement).checked).toBe(false);
    expect((screen.getByLabelText('What to do with About') as HTMLSelectElement).value).toBe('target');
    // A form is never removed by a sync: there is nothing to tick
    expect(screen.queryByLabelText('Remove Contact form from Staging')).toBeNull();
  });

  it('previews before it runs, and shows prices, orders and stock in the preview', async () => {
    const user = await open();
    expect((screen.getByRole('button', { name: 'Run…' }) as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    const preview = await screen.findByTestId('sync-report');
    expect(sent.at(-1)).toEqual({ action: 'preview', source: 'dev', target: 'stg', items: ['page:1', 'page:2'], arrive: 'keep' });
    expect(within(preview).getByText(/2 things would be added|1 thing would be added, 1 thing would be updated/)).toBeTruthy();
    expect(within(preview).getByText(/\$40\.00/)).toBeTruthy();
    expect(within(preview).getByText('$45.00')).toBeTruthy();
    expect(within(preview).getByText(/Products that have orders in Staging/)).toBeTruthy();
    expect(within(preview).getByText(/Stock in Staging is not changed/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Run…' }) as HTMLButtonElement).disabled).toBe(false);
    // Changing a choice makes the preview stale
    await user.click(screen.getByLabelText('Bring Pricing'));
    expect(screen.queryByTestId('sync-report')).toBeNull();
    expect((screen.getByRole('button', { name: 'Run…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('runs into Staging on a plain confirmation, then compares again', async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByTestId('sync-report');
    await user.click(screen.getByRole('button', { name: 'Run…' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText(/Type/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Sync now' }));
    await screen.findByText('Done');
    expect(sent.map((s) => s.action)).toEqual(['compare', 'preview', 'run', 'compare']);
    expect(screen.getByText(/A backup of Staging was made first/)).toBeTruthy();
  });

  it('into Production content arrives as drafts by default and the name must be typed', async () => {
    const user = await open('Production');
    expect((screen.getByRole('radio', { name: /As drafts to review/ }) as HTMLInputElement).checked).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByTestId('sync-report');
    expect(sent.at(-1)).toMatchObject({ arrive: 'draft' });
    await user.click(screen.getByRole('button', { name: 'Run…' }));
    const dialog = await screen.findByRole('dialog');
    const go = within(dialog).getByRole('button', { name: 'Sync now' });
    expect((go as HTMLButtonElement).disabled).toBe(true);
    await user.type(within(dialog).getByLabelText(/Type/), 'production');
    expect((go as HTMLButtonElement).disabled).toBe(true);
    await user.clear(within(dialog).getByLabelText(/Type/));
    await user.type(within(dialog).getByLabelText(/Type/), 'Production');
    await user.click(go);
    await screen.findByText('Done');
    expect(sent.find((s) => s.action === 'run')).toMatchObject({ typed_name: 'Production', arrive: 'draft' });
  });

  it('a removal and a choice for a conflict are sent only when made, and a removal asks for the name', async () => {
    const user = await open();
    await user.click(screen.getByLabelText('Remove Old offer from Staging'));
    await user.selectOptions(screen.getByLabelText('What to do with About'), 'source');
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByTestId('sync-report');
    expect(sent.at(-1)).toEqual({ action: 'preview', source: 'dev', target: 'stg', items: ['page:1', 'page:2', 'page:4'], remove: ['page:3'], arrive: 'keep', resolutions: { 'page:4': 'source' } });
    await user.click(screen.getByRole('button', { name: 'Run…' }));
    expect(within(await screen.findByRole('dialog')).getByLabelText(/Type/)).toBeTruthy();
  });

  it('replace one kind: only that kind is mirrored', async () => {
    const user = await open();
    await user.click(screen.getByLabelText('Replace pages in Staging'));
    expect((screen.getByLabelText('Remove Old offer from Staging') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Bring Home') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Pages in Staging will be a mirror of Development/)).toBeTruthy();
    // A form is never offered for replacing
    expect(screen.queryByLabelText('Replace forms in Staging')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByTestId('sync-report');
    expect(sent.at(-1)).toMatchObject({ replace: ['page'], items: ['page:1', 'page:2'] });
    expect(sent.at(-1)).not.toHaveProperty('remove');
  });

  it('replace all says what it removes and what it never removes', async () => {
    const user = await open();
    await user.click(screen.getByRole('checkbox', { name: /Replace all/ }));
    expect((screen.getByLabelText('Remove Old offer from Staging') as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Remove Old offer from Staging') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Forms, types and collections are never removed/)).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByTestId('sync-report');
    expect(sent.at(-1)).toMatchObject({ replace: ['page'] });
    expect(sent.at(-1)).not.toHaveProperty('remove');
  });

  it("shows an environment's refusal on the page, with what it is about", async () => {
    const user = await open();
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await screen.findByTestId('sync-report');
    refuseRun = { status: 409, body: { error: '1 thing was changed here since the last sync.', code: 'SYNC_CONFLICTS', details: { conflicts: [{ key: 'page:1', title: 'Home', state: 'conflict', changed: ['en.title'] }] } } };
    await user.click(screen.getByRole('button', { name: 'Run…' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Sync now' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('changed here since the last sync');
    expect(alert.textContent).toContain('Home: title (en)');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('someone who is not an Admin of both sees the comparison and nothing to run', async () => {
    roles = { source: 'ADMIN', target: 'EDITOR' };
    await open();
    expect(screen.getByText(/Syncing needs an Admin of both environments/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Preview' })).toBeNull();
    expect(screen.queryByLabelText('Bring Home')).toBeNull();
    expect(screen.queryByLabelText('Remove Old offer from Staging')).toBeNull();
  });
});
