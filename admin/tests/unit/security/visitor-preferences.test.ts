/** The demo account is shared: one visitor must not change what every other visitor sees. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const findUnique = vi.fn();
const update = vi.fn();
vi.mock('../../../src/lib/db', () => ({ prisma: { user: { findUnique: (...a: unknown[]) => findUnique(...a), update: (...a: unknown[]) => update(...a) } } }));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({ auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'u-1' }, session: { id: 's-1' } })) } } }));
vi.mock('../../../src/lib/audit', () => ({ recordAudit: vi.fn(async () => undefined) }));

import { GET, PATCH } from '../../../src/app/api/user/preferences/route';

const patch = (body: unknown) =>
  new NextRequest('http://localhost/api/user/preferences', { method: 'PATCH', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

describe('/api/user/preferences', () => {
  beforeEach(() => {
    findUnique.mockReset();
    update.mockReset().mockResolvedValue({ preferences: { colorMode: 'dark' } });
  });

  it('saves the colour mode for a person', async () => {
    findUnique.mockResolvedValue({ isDemoVisitor: false, preferences: {} });
    expect((await PATCH(patch({ colorMode: 'dark' }))).status).toBe(200);
    expect(update).toHaveBeenCalled();
  });

  it('refuses the demo visitor and stores nothing', async () => {
    findUnique.mockResolvedValue({ isDemoVisitor: true, preferences: { colorMode: 'light' } });
    expect((await PATCH(patch({ colorMode: 'dark' }))).status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it('gives the demo visitor no saved preferences, so the browser keeps its own', async () => {
    findUnique.mockResolvedValue({ isDemoVisitor: true, preferences: { colorMode: 'light' } });
    expect(await (await GET()).json()).toEqual({ preferences: {} });
  });

  it('refuses a colour mode that is not one of the three', async () => {
    findUnique.mockResolvedValue({ isDemoVisitor: false, preferences: {} });
    expect((await PATCH(patch({ colorMode: { $ne: 1 } }))).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});
