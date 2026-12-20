/**
 * "Copy to…" in an editor (spec 078): one thing, into another environment.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const tenant = vi.hoisted(() => ({
  environments: [
    { id: 'dev', name: 'Development', slug: 'development', type: 'DEVELOPMENT', color: null, isDefault: true },
    { id: 'stg', name: 'Staging', slug: 'staging', type: 'STAGING', color: null, isDefault: false },
    { id: 'prod', name: 'Production', slug: 'production', type: 'PRODUCTION', color: null, isDefault: false },
  ],
  single: false,
}));
vi.mock('@/lib/tenant-context', () => ({
  useOptionalTenant: () => ({ environments: tenant.single ? tenant.environments.slice(0, 1) : tenant.environments, currentEnvironment: tenant.environments[0] }),
}));

import { CopyToEnvironment, detailOf } from '../../../src/components/content/copy-to-environment';

const report = (dry: boolean) => ({
  dry_run: dry, arrive: 'draft', created: ['page:1', 'item:9', 'media:3'], updated: [], unchanged: [], left: [], removed: [], kept: [], history: 0, schedules: { brought: 0, past: [] }, notes: 0,
  commerce: { price_changes: [], stock_kept: 0, new_variants: [], with_orders: [] }, warnings: [],
});

describe('Copy to…', () => {
  const sent: Array<Record<string, unknown>> = [];
  let roles = { source: 'EDITOR', target: 'EDITOR' };
  let state = 'only_source';

  beforeEach(() => {
    sent.length = 0;
    roles = { source: 'EDITOR', target: 'EDITOR' };
    state = 'only_source';
    tenant.single = false;
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string) as Record<string, unknown>;
      sent.push(body);
      if (body.action === 'compare') {
        const target = tenant.environments.find((e) => e.id === body.target)!;
        return new Response(JSON.stringify({ data: {
          things: [{ key: 'page:1', kind: 'page', title: 'Home', detail: 'landing · home', state, changed: state === 'only_source' ? [] : ['en.fields.body'] }, { key: 'page:2', kind: 'page', title: 'Other', detail: 'landing · other', state: 'only_source', changed: [] }],
          counts: {}, last_synced_at: null, roles, environments: { source: { id: 'dev', name: 'Development', type: 'DEVELOPMENT' }, target: { id: target.id, name: target.name, type: target.type } },
        } }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: report(body.action === 'preview') }), { status: 200 });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  const open = async () => {
    render(<CopyToEnvironment what={{ kind: 'page', pageType: 'landing', slug: 'home' }} title="Home" />);
    fireEvent.click(screen.getByRole('button', { name: /Copy to/ }));
    return screen.findByRole('dialog');
  };

  it('names a thing the way the comparison does', () => {
    expect(detailOf({ kind: 'page', pageType: 'landing', slug: 'home' })).toBe('landing · home');
    expect(detailOf({ kind: 'page', pageType: '*', slug: 'about' })).toBe('no type · about');
    expect(detailOf({ kind: 'post', slug: 'hello' })).toBe('hello');
    expect(detailOf({ kind: 'item', collection: 'faq', id: 7 })).toBe('faq · #7');
  });

  it('is not offered when the tenant has one environment', () => {
    tenant.single = true;
    render(<CopyToEnvironment what={{ kind: 'post', slug: 'hello' }} title="Hello" />);
    expect(screen.queryByRole('button', { name: /Copy to/ })).toBeNull();
  });

  it('looks at the target first and says what would come along, then copies this one thing as a draft', async () => {
    const dialog = await open();
    await within(dialog).findByTestId('sync-report');
    expect(sent.map((s) => s.action)).toEqual(['compare', 'preview']);
    expect(sent[1]).toEqual({ action: 'preview', source: 'dev', target: 'stg', items: ['page:1'], arrive: 'draft' });
    expect(within(dialog).getByText(/Not in Staging yet/)).toBeTruthy();
    expect(within(dialog).getByText(/3 things would be added/)).toBeTruthy();
    // An Editor is not asked how it arrives
    expect(within(dialog).queryByRole('radio')).toBeNull();
    expect(within(dialog).getByText(/It arrives as a draft/)).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(sent.some((s) => s.action === 'run')).toBe(true));
    expect(sent.at(-1)).toMatchObject({ action: 'run', source: 'dev', target: 'stg', items: ['page:1'], arrive: 'draft' });
    await within(dialog).findByRole('button', { name: 'Done' });
  });

  it('into Production the name must be typed', async () => {
    const dialog = await open();
    await within(dialog).findByTestId('sync-report');
    fireEvent.change(within(dialog).getByLabelText('To'), { target: { value: 'prod' } });
    await within(dialog).findByLabelText(/Type/);
    const copy = within(dialog).getByRole('button', { name: 'Copy' }) as HTMLButtonElement;
    await waitFor(() => expect(within(dialog).queryByTestId('sync-report')).toBeTruthy());
    expect(copy.disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText(/Type/), { target: { value: 'Production' } });
    expect(copy.disabled).toBe(false);
    fireEvent.click(copy);
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ action: 'run', target: 'prod', typed_name: 'Production' }));
  });

  it('an Admin of both may choose how it arrives', async () => {
    roles = { source: 'ADMIN', target: 'OWNER' };
    const dialog = await open();
    await within(dialog).findByTestId('sync-report');
    fireEvent.click(within(dialog).getByRole('radio', { name: /As it is here/ }));
    // The preview is worked out again for what will run
    await waitFor(() => expect(sent.filter((s) => s.action === 'preview').at(-1)).toMatchObject({ arrive: 'keep' }));
    await waitFor(() => expect((within(dialog).getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ action: 'run', arrive: 'keep' }));
  });

  it('says so when the copy would go over changes made in the target, and sends that choice', async () => {
    state = 'target_changed';
    const dialog = await open();
    await within(dialog).findByText(/It was changed in Staging since the last copy/);
    await within(dialog).findByTestId('sync-report');
    expect(sent[1]).toMatchObject({ resolutions: { 'page:1': 'source' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(sent.at(-1)).toMatchObject({ action: 'run', resolutions: { 'page:1': 'source' } }));
  });

  it('has nothing to do when the target already has the same', async () => {
    state = 'same';
    const dialog = await open();
    await within(dialog).findByText(/There is nothing to copy/);
    expect((within(dialog).getByRole('button', { name: 'Copy' }) as HTMLButtonElement).disabled).toBe(true);
    expect(sent.map((s) => s.action)).toEqual(['compare']);
  });
});
