import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { UnifiedAuditLog, filtersToQuery, EMPTY_FILTERS } from '../../../src/components/audit/unified-audit-log';

const entry = (id: string, source: 'admin' | 'api', action: string, extra: Record<string, unknown> = {}) => ({
  id,
  source,
  timestamp: '2026-12-10T10:00:00.000Z',
  actorType: 'USER',
  actorId: 'u1',
  actorLabel: 'ada@example.com',
  action,
  category: 'CONTENT',
  outcome: 'SUCCESS',
  resourceType: 'page',
  resourceId: 'landing/home',
  resourceName: null,
  environmentId: source === 'api' ? 'e1' : null,
  environmentName: source === 'api' ? 'Production' : null,
  ipAddress: '1.2.3.4',
  userAgent: 'UA',
  requestId: 'r1',
  method: source === 'api' ? 'PATCH' : null,
  path: source === 'api' ? '/v2/pages/landing/home/' : null,
  status: source === 'api' ? 200 : null,
  metadata: { fields: ['title'] },
  ...extra,
});

describe('UnifiedAuditLog (spec 056)', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          entries: [entry('api:e1:1', 'api', 'content.page.updated'), entry('admin:2', 'admin', 'people.member.removed', { outcome: 'DENIED' })],
          nextBefore: '2026-12-10T10:00:00.000Z',
          apiErrors: [{ environmentId: 'e2', name: 'Staging', error: 'down' }],
        })
      )
    );
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const envs = [
    { id: 'e1', name: 'Production' },
    { id: 'e2', name: 'Staging' },
  ];

  it('marks each row with its source and environment', async () => {
    render(<UnifiedAuditLog tenantId="t1" environments={envs} />);
    const list = await screen.findByRole('list', { name: /audit entries/i });
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(2));
    const [apiRow, adminRow] = within(list).getAllByRole('listitem');
    expect(within(apiRow).getByText('API')).toBeTruthy();
    expect(within(apiRow).getByText('Production')).toBeTruthy();
    expect(within(adminRow).getByText('Admin')).toBeTruthy();
    expect(within(adminRow).getByText('denied')).toBeTruthy();
  });

  it('says when an environment\'s API events could not be loaded', async () => {
    render(<UnifiedAuditLog tenantId="t1" environments={envs} />);
    expect(await screen.findByText(/could not be loaded for Staging/)).toBeTruthy();
  });

  it('filters by environment, source and more', async () => {
    render(<UnifiedAuditLog tenantId="t1" environments={envs} />);
    await screen.findByRole('list', { name: /audit entries/i });
    fireEvent.change(screen.getByLabelText('Environment'), { target: { value: 'e1' } });
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'api' } });
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'DENIED' } });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const url = new URL(fetchMock.mock.calls[1][0], 'http://x');
    expect(url.pathname).toBe('/api/tenants/t1/audit-logs');
    expect(url.searchParams.get('environmentId')).toBe('e1');
    expect(url.searchParams.get('source')).toBe('api');
    expect(url.searchParams.get('outcome')).toBe('DENIED');
  });

  it('opens a detail drawer', async () => {
    render(<UnifiedAuditLog tenantId="t1" environments={envs} />);
    fireEvent.click(await screen.findByText('content.page.updated'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('PATCH /v2/pages/landing/home/ 200')).toBeTruthy();
    expect(within(dialog).getByText(/"title"/)).toBeTruthy();
  });

  it('loads older entries with the cursor', async () => {
    render(<UnifiedAuditLog tenantId="t1" environments={envs} />);
    fireEvent.click(await screen.findByRole('button', { name: /older entries/i }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(new URL(fetchMock.mock.calls[1][0], 'http://x').searchParams.get('before')).toBe('2026-12-10T10:00:00.000Z');
  });

  it('turns date inputs into whole-day bounds', () => {
    const q = filtersToQuery({ ...EMPTY_FILTERS, startDate: '2026-12-01', endDate: '2026-12-02' });
    expect(q.get('startDate')).toBe('2026-12-01T00:00:00.000Z');
    expect(q.get('endDate')).toBe('2026-12-02T23:59:59.999Z');
  });
});
