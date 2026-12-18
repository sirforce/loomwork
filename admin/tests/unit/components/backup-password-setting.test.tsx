import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BackupPasswordSetting } from '@/components/transfer/backup-password-setting';

const password = 'correct horse battery staple';
const key = { hint: 'the horse one', fingerprint: '0123456789abcdef', set_at: '2026-12-18T10:00:00.000Z' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('BackupPasswordSetting (spec 064 §8)', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('says what nightly backups hold without a password, and sets one behind the warning', async () => {
    fetchMock.mockResolvedValueOnce(json({ key: null })).mockResolvedValueOnce(json({ key, synced: ['e1', 'e2'], failed: [] }));
    render(<BackupPasswordSetting tenantId="t-1" tenantName="Ember & Oak" />);
    expect((await screen.findByTestId('backup-password-setting')).textContent).toMatch(/No backup password.*no orders, form submissions or secrets/);

    fireEvent.click(screen.getByRole('button', { name: 'Set a backup password' }));
    expect(screen.getByTestId('backup-password-setting').textContent).toContain('cannot be recovered');
    const save = screen.getByRole('button', { name: /Save the backup password/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Backup password'), { target: { value: password } });
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'not the same at all' } });
    expect(screen.getByRole('alert').textContent).toMatch(/not the same/);
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: password } });
    fireEvent.change(screen.getByLabelText('Hint (optional)'), { target: { value: 'the horse one' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);

    await waitFor(() => expect(screen.getByTestId('backup-password-setting').textContent).toMatch(/Backup password set on .*hint: the horse one/));
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(url).toBe('/api/tenants/t-1/backup-password');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ password, confirm: password, hint: 'the horse one' });
    // The form is gone and the password with it
    expect(screen.queryByLabelText('Backup password')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/from tonight on are encrypted/);
  });

  it('says older backups keep their password when it is changed, and can remove it', async () => {
    fetchMock.mockResolvedValueOnce(json({ key })).mockResolvedValueOnce(json({ key: null, synced: [], failed: [] }));
    render(<BackupPasswordSetting tenantId="t-1" tenantName="Ember & Oak" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Change the backup password' }));
    expect(screen.getByTestId('backup-password-setting').textContent).toMatch(/older nightly backups keep needing the password they were made with/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /Remove it/ }));
    await waitFor(() => expect(screen.getByTestId('backup-password-setting').textContent).toMatch(/No backup password/));
    expect(fetchMock.mock.calls[1]![1].method).toBe('DELETE');
  });

  it('shows the server\'s refusal and nothing to people who are not owners', async () => {
    fetchMock.mockResolvedValueOnce(json({ error: 'Only owners' }, 403));
    const { container } = render(<BackupPasswordSetting tenantId="t-1" tenantName="Ember & Oak" />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
