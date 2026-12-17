import { describe, it, expect, vi, beforeEach } from 'vitest';

const redirect = vi.fn();
vi.mock('next/navigation', () => ({ redirect: (url: string) => redirect(url) }));
const getServerSession = vi.hoisted(() => vi.fn(async () => ({ user: { id: 'ada' } })));
vi.mock('../../../src/lib/auth-server', () => ({ getServerSession }));
vi.mock('../../../src/lib/demo-visitor', () => ({ isDemoVisitor: vi.fn(async (id: string) => id === 'visitor') }));

describe('/settings', () => {
  beforeEach(() => redirect.mockReset());

  it('sends the header Settings link to the first settings section', async () => {
    const { default: SettingsIndex } = await import('../../../src/app/(dashboard)/settings/page');
    await SettingsIndex();
    expect(redirect).toHaveBeenCalledWith('/settings/environments');
  });

  it('sends the demo visitor to a section it can open (spec 058)', async () => {
    getServerSession.mockResolvedValueOnce({ user: { id: 'visitor' } });
    const { default: SettingsIndex } = await import('../../../src/app/(dashboard)/settings/page');
    await SettingsIndex();
    expect(redirect).toHaveBeenCalledWith('/settings/theme');
  });
});
