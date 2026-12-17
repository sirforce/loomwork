import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { RetentionSettings } from '../../../src/components/audit/retention-settings';

describe('RetentionSettings (spec 056)', () => {
  const fetchMock = vi.fn();
  let current = 'forever';
  let canEdit = true;

  beforeEach(() => {
    current = 'forever';
    canEdit = true;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        current = body.retention;
        return new Response(JSON.stringify({ retention: body.retention, synced: ['e1'], failed: [] }));
      }
      if (url.includes('preview=')) {
        return new Response(
          JSON.stringify({ preview: { admin: 12, api: [{ environmentId: 'e1', name: 'Production', count: 30 }], total: 42, cutoff: '2026-09-01T00:00:00Z' } })
        );
      }
      return new Response(JSON.stringify({ retention: current, tenantName: 'Acme Corp', canEdit }));
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('always shows that pruned entries cannot be recovered', async () => {
    render(<RetentionSettings tenantId="t1" />);
    expect(await screen.findByText(/Deleted entries cannot be recovered\. Export the log first/)).toBeTruthy();
  });

  it('confirms a shorter period with the prune count and the tenant name', async () => {
    render(<RetentionSettings tenantId="t1" />);
    const select = (await screen.findByLabelText(/keep audit entries for/i)) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: '90d' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

    expect((await screen.findByTestId('prune-count')).textContent).toMatch(/deletes 42 entries/);
    const confirm = screen.getByRole('button', { name: /shorten retention/i }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);

    fireEvent.change(screen.getByLabelText(/to confirm/i), { target: { value: 'Acme Corp' } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')!;
    expect(JSON.parse(String(put[1].body))).toEqual({ retention: '90d', confirmName: 'Acme Corp' });
  });

  it('saves a longer period without confirmation', async () => {
    current = '30d';
    render(<RetentionSettings tenantId="t1" />);
    const select = (await screen.findByLabelText(/keep audit entries for/i)) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('30d'));
    fireEvent.change(select, { target: { value: 'forever' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PUT')).toBe(true));
    expect(screen.queryByTestId('prune-count')).toBeNull();
  });

  it('is read-only for admins who are not owners', async () => {
    canEdit = false;
    render(<RetentionSettings tenantId="t1" />);
    expect(await screen.findByText(/only owners and super admins/i)).toBeTruthy();
    expect(((await screen.findByLabelText(/keep audit entries for/i)) as HTMLSelectElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /^save$/i })).toBeNull();
  });
});
