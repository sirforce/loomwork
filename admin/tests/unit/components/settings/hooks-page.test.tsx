/** Settings → Hooks (spec 067): gates are listed and managed, code hooks are read-only, a secret is shown once. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const { proxyFetch } = vi.hoisted(() => ({ proxyFetch: vi.fn() }));
vi.mock('@/lib/proxy-fetch', () => ({ proxyFetch }));

import HooksPage from '@/app/(dashboard)/settings/hooks/page';

const gate = { id: 'g1', name: 'Legal sign-off', events: ['content:page:before_publish'], url: 'https://gate.example/legal', timeout_ms: 2000, fail_mode: 'closed', priority: 100, include_answers: false, is_active: true, created_at: '2026-12-18T00:00:00Z', updated_at: '2026-12-18T00:00:00Z' };
const overview = {
  contract: 1,
  events: [
    { name: 'content:page:before_publish', kinds: ['gate'], gate: true },
    { name: 'content:page:after_publish', kinds: ['announce'], gate: false },
    { name: 'forms:submission:before_create', kinds: ['transform', 'gate'], gate: true },
  ],
  code_hooks: [{ name: 'trim-headline', events: ['content:page:before_create'], kind: 'transform', priority: 100, timeout_ms: 2000, file: 'sample.mjs' }],
  gates: [gate],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
type Call = { url: string; method: string; body?: any };
let calls: Call[];
let replies: Record<string, (call: Call) => Response>;

beforeEach(() => {
  calls = [];
  replies = {};
  proxyFetch.mockImplementation(async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? 'GET', ...(typeof init?.body === 'string' && { body: JSON.parse(init.body) }) };
    calls.push(call);
    const reply = replies[`${call.method} ${url}`];
    return reply ? reply(call) : json({ data: overview });
  });
});
afterEach(() => vi.clearAllMocks());

describe('Settings → Hooks', () => {
  it('lists the gates with how they fail, and the code hooks as read-only', async () => {
    render(<HooksPage />);
    expect(await screen.findByText('Legal sign-off')).toBeTruthy();
    expect(calls[0]).toEqual({ url: '/api/cms/admin/hooks/', method: 'GET' });
    expect(screen.getByText('Refuses if it cannot answer')).toBeTruthy();
    expect(screen.getByText('https://gate.example/legal')).toBeTruthy();
    const code = screen.getByRole('region', { name: 'Code hooks' });
    expect(within(code).getByText('trim-headline')).toBeTruthy();
    expect(within(code).getByText(/cannot be changed from the Admin UI/)).toBeTruthy();
    expect(within(code).queryByRole('button')).toBeNull();
  });

  it('adds a gate and shows its secret once', async () => {
    replies['POST /api/cms/admin/hooks/gates/'] = () => json({ data: { ...gate, id: 'g2', name: 'Credit', secret: 'lwh_shown-once-0123456789' } }, 201);
    render(<HooksPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Add HTTP gate/ }));
    const dialog = await screen.findByRole('dialog');
    // Nothing is sent until the form can be sent
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add gate' }));
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', 'Give the gate a name.');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Credit' } });
    fireEvent.change(within(dialog).getByLabelText('Address'), { target: { value: 'https://gate.example/credit' } });
    // Answers can only be sent for a forms event, and are off until switched on
    expect(within(dialog).queryByLabelText("Send respondents' answers")).toBeNull();
    fireEvent.click(within(dialog).getByLabelText('Before it is stored'));
    expect(within(dialog).getByLabelText("Send respondents' answers").getAttribute('aria-checked')).toBe('false');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add gate' }));

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ name: 'Credit', url: 'https://gate.example/credit', events: ['forms:submission:before_create'], timeout_ms: 2000, fail_mode: 'closed', priority: 100, include_answers: false });
    const shown = await screen.findByLabelText('Signing secret');
    expect((shown as HTMLInputElement).value).toBe('lwh_shown-once-0123456789');
    expect(screen.getByText(/shown this once and cannot be read again/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'I have stored it' }));
    await waitFor(() => expect(screen.queryByLabelText('Signing secret')).toBeNull());
    expect(document.body.textContent).not.toContain('lwh_shown-once');
  });

  it('warns before a gate is set to allow when it cannot answer', async () => {
    render(<HooksPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Edit/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByText(/go ahead unchecked/)).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('If it cannot answer'), { target: { value: 'open' } });
    expect(within(dialog).getByText(/go ahead unchecked/)).toBeTruthy();
  });

  it('tests a gate and says what came back', async () => {
    replies['POST /api/cms/admin/hooks/gates/g1/test/'] = () => json({ data: { event: 'content:page:before_publish', sample: true, ok: true, allow: false, message: 'Not yet', duration_ms: 31 } });
    render(<HooksPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Test/ }));
    expect(await screen.findByText('Test (content:page:before_publish): Refused in 31 ms: “Not yet”.')).toBeTruthy();
  });

  it('switches a gate off, and asks before making a new secret', async () => {
    replies['POST /api/cms/admin/hooks/gates/g1/rotate-secret/'] = () => json({ data: { ...gate, secret: 'lwh_new-secret-abcdef' } });
    render(<HooksPage />);
    fireEvent.click(await screen.findByRole('switch', { name: 'Legal sign-off: switch off' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ url: '/api/cms/admin/hooks/gates/g1/', body: { is_active: false } });

    fireEvent.click(screen.getByRole('button', { name: /New secret/ }));
    expect(await screen.findByText(/The current secret stops working at once/)).toBeTruthy();
    expect(calls.some((c) => c.url.endsWith('/rotate-secret/'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Make a new secret' }));
    expect(((await screen.findByLabelText('Signing secret')) as HTMLInputElement).value).toBe('lwh_new-secret-abcdef');
  });

  it('says who manages hooks when the person may not', async () => {
    proxyFetch.mockImplementation(async () => json({ error: 'Forbidden' }, 403));
    render(<HooksPage />);
    expect((await screen.findByRole('alert')).textContent).toContain('Hooks are managed by Admins and Owners');
    expect((screen.getByRole('button', { name: /Add HTTP gate/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
