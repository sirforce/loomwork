import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const isDemoVisitor = vi.hoisted(() => vi.fn(async (id: string) => id === 'visitor'));
const getServerSession = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/demo-visitor', () => ({ isDemoVisitor }));
vi.mock('../../../src/lib/auth-server', () => ({ getServerSession }));

import { DemoVisitorGate } from '../../../src/components/layout/demo-visitor-gate';

const gate = async (area: Parameters<typeof DemoVisitorGate>[0]['area']) =>
  render(await DemoVisitorGate({ area, children: <p>Secret key list</p> }));

describe('DemoVisitorGate (spec 058)', () => {
  beforeEach(() => getServerSession.mockReset());

  it('refuses the page for the demo visitor without rendering it', async () => {
    getServerSession.mockResolvedValue({ user: { id: 'visitor' } });
    await gate('api-keys');
    expect(screen.getByRole('heading', { name: 'Not available in the demo' })).toBeTruthy();
    expect(screen.getByText('API keys are not available in the read-only demo.')).toBeTruthy();
    expect(screen.queryByText('Secret key list')).toBeNull();
    expect(screen.getByRole('link', { name: /dashboard/i }).getAttribute('href')).toBe('/dashboard');
  });

  it('renders the page for everyone else', async () => {
    getServerSession.mockResolvedValue({ user: { id: 'ada' } });
    await gate('webhooks');
    expect(screen.getByText('Secret key list')).toBeTruthy();
  });

  it('leaves signed-out requests to the page (the layout sends them to sign-in)', async () => {
    getServerSession.mockResolvedValue(null);
    await gate('backups');
    expect(screen.getByText('Secret key list')).toBeTruthy();
  });
});
