import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { BackupLevelFields, RestorePasswordField, emptySecret, passwordProblem, type BackupSecret } from '@/components/transfer/backup-password';
import { createBackup, previewImport, restoreBackup } from '@/lib/transfer-client';

const good: BackupSecret = { level: 'everything', password: 'correct horse battery staple', confirm: 'correct horse battery staple', hint: 'the horse one' };

describe('the backup password (spec 064 §5)', () => {
  afterEach(cleanup);

  it('a content backup needs no password; the other levels need one of 12 characters, typed twice', () => {
    expect(passwordProblem(emptySecret)).toBeNull();
    expect(passwordProblem({ ...good, password: 'short', confirm: 'short' })).toMatch(/12 characters/);
    expect(passwordProblem({ ...good, confirm: 'correct horse battery stapl' })).toMatch(/not the same/);
    expect(passwordProblem({ ...good, level: 'personal' })).toBeNull();
    expect(passwordProblem(good)).toBeNull();
  });

  it('refuses a hint that gives the password away', () => {
    expect(passwordProblem({ ...good, hint: 'it is Correct Horse Battery Staple' })).toMatch(/must not contain the password/);
  });

  it('asks for nothing until a level with personal data is chosen, then warns that a lost password cannot be recovered', () => {
    const onChange = vi.fn();
    const { rerender } = render(<BackupLevelFields value={emptySecret} onChange={onChange} />);
    expect(screen.queryByTestId('backup-password')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Everything/ }));
    expect(onChange).toHaveBeenCalledWith({ ...emptySecret, level: 'everything' });

    rerender(<BackupLevelFields value={{ ...emptySecret, level: 'everything' }} onChange={onChange} />);
    const box = screen.getByTestId('backup-password').textContent!;
    expect(box).toContain('If you lose this password, the encrypted parts of this backup cannot be recovered');
    expect(box).toContain('It is not stored anywhere');
    expect(box).toMatch(/hint is stored with the backup, unencrypted/);
    expect((screen.getByLabelText('Backup password') as HTMLInputElement).type).toBe('password');
    expect(screen.getByLabelText('Type it again')).toBeTruthy();
    // No complaint before anything is typed
    expect(screen.queryByRole('alert')).toBeNull();

    rerender(<BackupLevelFields value={{ ...good, confirm: 'something else entirely' }} onChange={onChange} />);
    expect(screen.getByRole('alert').textContent).toMatch(/not the same/);
  });

  it('on restore shows the hint and says what happens without the password', () => {
    render(<RestorePasswordField hint="the horse one" sections={['personal', 'secrets']} value="" onChange={() => {}} />);
    const box = screen.getByTestId('restore-password').textContent!;
    expect(screen.getByTestId('password-hint').textContent).toContain('the horse one');
    expect(box).toMatch(/Leave it empty to restore everything else/);
    expect(box).toMatch(/only restored into the environment the\s+backup came from/);
  });
});

describe('transfer client and the backup password', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: {} }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());
  const body = (i: number) => JSON.parse(fetchMock.mock.calls[i]![1].body);

  it('sends the password only with a level that is encrypted, and only when one was typed', async () => {
    await createBackup({ label: 'Plain', includeMedia: true, level: 'content', password: 'left over from before', hint: 'x' });
    expect(body(0)).toEqual({ label: 'Plain', include_media: true });
    await createBackup({ level: 'everything', password: good.password, hint: good.hint });
    expect(body(1)).toEqual({ level: 'everything', password: good.password, hint: good.hint });
    await restoreBackup('b1', { dryRun: true });
    expect(body(2)).toEqual({ dry_run: true });
    await restoreBackup('b1', { password: good.password });
    expect(body(3)).toEqual({ password: good.password });
    await previewImport({ format: 'loomwork-package' }, 'replace', false, good.password);
    expect(body(4)).toMatchObject({ mode: 'replace', dry_run: true, password: good.password });
    await previewImport({ format: 'loomwork-package' }, 'replace');
    expect(body(5)).not.toHaveProperty('password');
  });

  it('a wrong password comes back as the server says it', async () => {
    fetchMock.mockImplementationOnce(async () => new Response(JSON.stringify({ status: 422, code: 'WRONG_PASSWORD', message: 'That is not the password this backup was made with. Nothing was changed.' }), { status: 422 }));
    await expect(restoreBackup('b1', { password: 'nope nope nope' })).rejects.toThrow(/not the password this backup was made with/);
  });
});
