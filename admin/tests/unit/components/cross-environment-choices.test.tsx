import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { CrossEnvironmentChoices, hasChoices } from '@/components/transfer/cross-environment-choices';
import { previewImport, restoreBackup, type CrossEnvironmentOptions, type OptIn } from '@/lib/transfer-client';
import { tenantHeaders } from '@/lib/actor-headers';
import { createHmac } from 'node:crypto';

const options: CrossEnvironmentOptions = {
  needs_password: false,
  webhooks: [
    { id: 'aaaaaaaaaaaa', name: 'Site revalidate', url: 'https://www.example.test/hook', was_active: true, has_secret: true, secret_in_backup: true, in_use_by: [] },
    { id: 'bbbbbbbbbbbb', name: 'Plain', url: 'https://plain.example.test/', was_active: true, has_secret: false, secret_in_backup: false, in_use_by: [] },
  ],
  provider_keys: [{ provider: 'stripe', mode: 'live', live: true, fields: [{ field: 'secret_key', hint: '0000' }], never: ['webhook_secret'], blocked: null }],
  orders: { count: 12 },
  form_submissions: { count: 1 },
};
const show = (value: OptIn = {}, over: Partial<CrossEnvironmentOptions> = {}) => {
  const onChange = vi.fn();
  render(<CrossEnvironmentChoices options={{ ...options, ...over }} value={value} onChange={onChange} sourceName="Ember & Oak / Production" envName="Development" />);
  return onChange;
};

describe('CrossEnvironmentChoices (spec 064 §7.3)', () => {
  afterEach(cleanup);

  it('starts with nothing chosen and says nothing crosses unless ticked', () => {
    show();
    expect(screen.getByTestId('cross-environment-choices').textContent).toMatch(/stays behind unless you tick it here/);
    expect(screen.getAllByRole('checkbox').every((c) => c.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(hasChoices({})).toBe(false);
    expect(hasChoices({ webhooks: { aaaaaaaaaaaa: { active: false } }, provider_keys: { stripe: [] } })).toBe(false);
  });

  it('each webhook has its own choices, each with its warning; a webhook without a secret has no secret to copy', () => {
    const onChange = show();
    const hook = within(screen.getByTestId('webhook-aaaaaaaaaaaa'));
    expect(hook.getByText(/No other environment of this tenant calls https:\/\/www.example.test\/hook now/)).toBeTruthy();
    fireEvent.click(hook.getByRole('checkbox', { name: /Switch it on here/ }));
    expect(onChange).toHaveBeenLastCalledWith({ webhooks: { aaaaaaaaaaaa: { active: true } } });
    fireEvent.click(hook.getByRole('checkbox', { name: /Copy its signing secret/ }));
    expect(onChange).toHaveBeenLastCalledWith({ webhooks: { aaaaaaaaaaaa: { secret: true } } });
    expect(within(screen.getByTestId('webhook-bbbbbbbbbbbb')).queryByRole('checkbox', { name: /signing secret/ })).toBeNull();
  });

  it('a webhook whose address another environment still calls cannot be switched on, and says who calls it', () => {
    show({}, { webhooks: [{ ...options.webhooks[0]!, in_use_by: ['Ember & Oak / Production'] }] });
    const hook = within(screen.getByTestId('webhook-aaaaaaaaaaaa'));
    expect(hook.getByTestId('in-use-aaaaaaaaaaaa').textContent).toMatch(/Already called by Ember & Oak \/ Production\. It cannot be switched on here/);
    expect(hook.queryByRole('checkbox', { name: /Switch it on here/ })).toBeNull();
    // Its secret can still be chosen
    expect(hook.getByRole('checkbox', { name: /Copy its signing secret/ })).toBeTruthy();
  });

  it('says when a key is in use by another environment now', () => {
    show({}, { provider_keys: [{ ...options.provider_keys[0]!, fields: [{ field: 'secret_key', hint: '0000', in_use_by: ['Ember & Oak / Production'] }] }] });
    expect(screen.getByRole('checkbox', { name: /Copy the secret key \(ends in 0000\): in use by Ember & Oak \/ Production now/ })).toBeTruthy();
  });

  it('a live key is named as live, one field at a time, and the provider\'s own signing secret is never offered', () => {
    const onChange = show();
    const stripe = within(screen.getByTestId('provider-stripe'));
    expect(stripe.getByText(/LIVE keys: real money/)).toBeTruthy();
    expect(stripe.getByText(/real charges, real customers/)).toBeTruthy();
    expect(stripe.getByText(/Never copied: the webhook secret/)).toBeTruthy();
    expect(stripe.getAllByRole('checkbox')).toHaveLength(1);
    fireEvent.click(stripe.getByRole('checkbox', { name: /Copy the secret key \(ends in 0000\)/ }));
    expect(onChange).toHaveBeenLastCalledWith({ provider_keys: { stripe: ['secret_key'] } });
  });

  it('a provider that cannot be copied here says why and offers nothing', () => {
    show({}, { provider_keys: [{ ...options.provider_keys[0]!, blocked: 'This installation is test-only: live keys are refused.' }] });
    const stripe = within(screen.getByTestId('provider-stripe'));
    expect(stripe.getByText(/test-only/)).toBeTruthy();
    expect(stripe.queryAllByRole('checkbox')).toHaveLength(0);
  });

  it('orders come only as marked copies, and submissions with a notice about personal data', () => {
    const onChange = show();
    expect(screen.getByText(/marked as imported and as a test order.*cannot be fulfilled, refunded or changed/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Copy 12 orders as marked copies/ }));
    expect(onChange).toHaveBeenLastCalledWith({ orders: 'marked_copy' });
    expect(screen.getByText(/copies personal data/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /Copy 1 form submission(?!s)/ }));
    expect(onChange).toHaveBeenLastCalledWith({ form_submissions: true });
  });

  it('unticking removes the choice', () => {
    const onChange = show({ orders: 'marked_copy', provider_keys: { stripe: ['secret_key'] } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Copy 12 orders/ }));
    expect(onChange).toHaveBeenLastCalledWith({ provider_keys: { stripe: ['secret_key'] } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Copy the secret key/ }));
    expect(onChange).toHaveBeenLastCalledWith({ orders: 'marked_copy', provider_keys: { stripe: [] } });
  });

  it('without the password, says what the password would add', () => {
    show({}, { needs_password: true, provider_keys: [], orders: null, form_submissions: null, webhooks: [{ ...options.webhooks[0]!, secret_in_backup: false }] });
    expect(screen.getByTestId('needs-password').textContent).toMatch(/Give the backup password/);
    expect((screen.getByRole('checkbox', { name: /Copy its signing secret/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('sending the choices', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('only when there are some', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => new Response(JSON.stringify({ data: {} }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const body = (i: number) => JSON.parse((fetchMock.mock.calls[i]![1] as RequestInit).body as string);
    await previewImport({ format: 'loomwork-package' }, 'replace', false, '', { orders: 'marked_copy' });
    expect(body(0).opt_in).toEqual({ orders: 'marked_copy' });
    await previewImport({ format: 'loomwork-package' }, 'replace');
    expect(body(1)).not.toHaveProperty('opt_in');
    await restoreBackup('b1', { optIn: { form_submissions: true } });
    expect(body(2)).toEqual({ opt_in: { form_submissions: true } });
  });

  it('the Admin vouches for the tenant of an environment, signed for that environment', () => {
    const now = 1_797_600_000_000;
    const h = tenantHeaders('tenant-1', 'env-dev', { PROVISIONING_SECRET: 's3cret' }, now);
    const t = Math.floor(now / 1000);
    expect(h['X-Loomwork-Tenant']).toBe('tenant-1');
    expect(h['X-Loomwork-Tenant-Signature']).toBe(`t=${t},v1=${createHmac('sha256', 's3cret').update(`tenant:${t}:tenant-1:env-dev`).digest('hex')}`);
    expect(tenantHeaders(null, 'env-dev')).toEqual({});
    expect(tenantHeaders('tenant-1', 'env-dev', {})).toEqual({ 'X-Loomwork-Tenant': 'tenant-1' });
  });
});
