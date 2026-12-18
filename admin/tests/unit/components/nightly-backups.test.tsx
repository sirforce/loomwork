import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NightlyBackups } from '../../../src/components/transfer/nightly-backups';

const zero = { pages: 0, posts: 0 };
const report = (dry: boolean) => ({ dry_run: dry, mode: 'replace', created: { ...zero, pages: 2 }, updated: zero, skipped: zero, deleted: { ...zero, posts: 1 }, warnings: [] });

describe('NightlyBackups (spec 058 §5)', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    // The backup password setting (spec 064 §8) asks for itself; these tests are about the list, so it stays hidden
    vi.stubGlobal('fetch', (url: unknown, init?: unknown) =>
      String(url).endsWith('/backup-password') ? Promise.resolve(new Response('{}', { status: 403 })) : fetchMock(url, init)
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  it('renders nothing for users who are not owners', async () => {
    fetchMock.mockResolvedValue(json({ error: 'Only tenant owners can access nightly backups' }, 403));
    const { container } = render(<NightlyBackups tenantId="t-1" environmentId="e-1" envName="Production" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });

  it('says when nightly backups are not configured', async () => {
    fetchMock.mockResolvedValue(json({ configured: false, data: [] }));
    render(<NightlyBackups tenantId="t-1" environmentId="e-1" envName="Production" />);
    expect(await screen.findByText(/not configured/)).toBeTruthy();
  });

  it('lists backups and restores one after a dry run', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ configured: true, data: [{ key: 'acme/production/2026-12-16.loomwork.json.gz', date: '2026-12-16', size: 2048 }] }))
      .mockResolvedValueOnce(json({ data: report(true) }))
      .mockResolvedValueOnce(json({ data: report(false) }));
    render(<NightlyBackups tenantId="t-1" environmentId="e-1" envName="Production" tenantName="Acme" production />);
    expect(await screen.findByText('2026-12-16')).toBeTruthy();
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/tenants/t-1/environments/e-1/backups/nightly');

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(await screen.findByText(/Restore the nightly backup of 2026-12-16/)).toBeTruthy();
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe('/api/tenants/t-1/environments/e-1/backups/nightly/2026-12-16/restore');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ dryRun: true });

    // Spec 064 §7.1: nothing is restored until the names are typed, for Production the tenant's too
    const confirm = screen.getAllByRole('button', { name: 'Restore' }).at(-1)! as HTMLButtonElement;
    await screen.findByTestId('restore-confirmation');
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/environment's name/), { target: { value: 'Production' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/tenant's name/), { target: { value: 'Acme' } });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.click(confirm);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse((fetchMock.mock.calls[2]![1] as RequestInit).body as string)).toEqual({ dryRun: false });
    expect(await screen.findByText(/Restored the nightly backup of 2026-12-16/)).toBeTruthy();
  });

  it("after the environment changes, an older answer arriving last does not replace the new environment's list", async () => {
    // The first request (for the previous environment) answers only after the second one has
    let answerOld: (r: Response) => void = () => {};
    fetchMock
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { answerOld = resolve; }))
      .mockResolvedValueOnce(json({ configured: true, data: [{ key: 'acme/development/2026-12-18.loomwork.json.gz', date: '2026-12-18', size: 248 }] }));

    const view = render(<NightlyBackups tenantId="t-1" environmentId="prod" envName="Production" />);
    view.rerender(<NightlyBackups tenantId="t-1" environmentId="dev" envName="Development" />);
    expect(await screen.findByText(/248 B/)).toBeTruthy();

    answerOld(json({ configured: true, data: [{ key: 'acme/production/2026-12-18.loomwork.json.gz', date: '2026-12-18', size: 4300000 }] }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText(/248 B/)).toBeTruthy();
    expect(screen.queryByText(/4\.1 MB/)).toBeNull();
    expect(String(fetchMock.mock.calls[1]![0])).toContain('/environments/dev/');
  });

  it('verifies a backup against its checksums without restoring anything (spec 064)', async () => {
    const ok = { ok: true, verifiable: true, version: 2, manifest_ok: true, sections: [{ name: 'pages', items: 2, status: 'ok' }], media: { files: 3, checked: 3, damaged: [] }, damaged: [] };
    fetchMock
      .mockResolvedValueOnce(json({ configured: true, data: [{ key: 'acme/production/2026-12-18.loomwork.json.gz', date: '2026-12-18', size: 2048 }] }))
      .mockResolvedValueOnce(json({ data: ok }));
    render(<NightlyBackups tenantId="t-1" environmentId="e-1" envName="Production" />);
    fireEvent.click(await screen.findByRole('button', { name: /Verify/ }));
    expect((await screen.findByTestId('verification')).textContent).toBe('Verified: 1 sections and 3 media files match their checksums.');
    expect(String(fetchMock.mock.calls[1]![0])).toBe('/api/tenants/t-1/environments/e-1/backups/nightly/2026-12-18/verify');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

