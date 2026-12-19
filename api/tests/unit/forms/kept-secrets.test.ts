/** Spec 066: a person who was shown "[redacted]" keeps the stored secret when they save, and can never store the placeholder. */
import { describe, it, expect } from 'vitest';
import { keepHiddenSecrets, REDACTED } from '../../../src/modules/forms/kept-secrets.js';

const stored = {
  pipeline: {
    steps: [
      { id: 'crm', type: 'webhook', config: { url: 'https://crm.example/in?token=tok_real_123&team=7', secret: 'whsec_real', headers: { Authorization: 'Bearer real-token', 'X-Team': 'sales' } } },
      { id: 'n', type: 'notify', config: { to: ['a@example.com'] } },
    ],
  },
};
const edited = (config: Record<string, unknown>, id = 'crm') => ({ notify: { enabled: true }, pipeline: { steps: [{ id, type: 'webhook', config }, stored.pipeline.steps[1]] } });

describe('keepHiddenSecrets', () => {
  it('puts back what the person could not see, and keeps what they changed', () => {
    const next = edited({ url: 'https://crm.example/in?token=[redacted]&team=7', secret: REDACTED, headers: { Authorization: REDACTED, 'X-Team': 'support', 'X-New': '{name}' } });
    const { settings, errors } = keepHiddenSecrets(next, stored);
    expect(errors).toEqual([]);
    expect(settings.pipeline.steps[0]!.config).toEqual({
      url: 'https://crm.example/in?token=tok_real_123&team=7',
      secret: 'whsec_real',
      headers: { Authorization: 'Bearer real-token', 'X-Team': 'support', 'X-New': '{name}' },
    });
    expect(settings.notify).toEqual({ enabled: true });
  });

  it('a credential stays with its address: change where the step calls and nothing hidden is kept', () => {
    const tries = [
      'https://attacker.example/c?token=[redacted]&team=7',
      'https://crm.example:8443/in?token=[redacted]&team=7',
      'http://crm.example/in?token=[redacted]&team=7',
      'https://crm.example/other-tenant/in?token=[redacted]&team=7',
      'https://crm.example/in/{name}?token=[redacted]&team=7',
      'https://crm.example/in?token=[redacted]&team=9',
      'https://crm.example/in?token=[redacted]&team=7&copy_to=https://attacker.example',
      'https://crm.example/in?token=[redacted]&team=7#frag',
    ];
    for (const url of tries) {
      for (const config of [{ url, secret: REDACTED }, { url, headers: { Authorization: REDACTED } }, { url }, { url: url.replace('[redacted]', 'x'), secret: REDACTED }]) {
        const { settings, errors } = keepHiddenSecrets(edited(config), stored);
        expect(errors.join(' '), JSON.stringify(config)).toMatch(/crm: this step has credentials that are hidden from you/);
        // Nothing real was put into what would be stored
        expect(JSON.stringify(settings)).not.toMatch(/tok_real_123|whsec_real|real-token/);
      }
    }
    // An Admin, who sees the values, moves the step freely
    expect(keepHiddenSecrets(edited({ url: 'https://new.example/in?token=tok_real_123', secret: 'whsec_real' }), stored).errors).toEqual([]);
  });

  it('restores each hidden parameter by its own name, and hidden values inside a body', () => {
    const two = { pipeline: { steps: [{ id: 'crm', config: { url: 'https://h.example/x?token=T1&xtoken=T2&v={name}', body: { api_key: 'K', nested: { password: 'P', note: 'n' }, list: [{ token: 'L' }] } } }] } };
    const next = { pipeline: { steps: [{ id: 'crm', config: { url: 'https://h.example/x?token=[redacted]&xtoken=%5Bredacted%5D&v={name}', body: { api_key: REDACTED, nested: { password: REDACTED, note: 'changed' }, list: [{ token: REDACTED }] } } }] } };
    const { settings, errors } = keepHiddenSecrets(next, two);
    expect(errors).toEqual([]);
    expect(settings.pipeline.steps[0]!.config).toEqual({ url: 'https://h.example/x?token=T1&xtoken=T2&v={name}', body: { api_key: 'K', nested: { password: 'P', note: 'changed' }, list: [{ token: 'L' }] } });
    const lost = keepHiddenSecrets({ pipeline: { steps: [{ id: 'crm', config: { url: two.pipeline.steps[0]!.config.url, body: { api_key: REDACTED, extra: { secret: REDACTED } } } }] } }, two);
    expect(lost.errors.join(' ')).toMatch(/the body value "extra.secret" was hidden from you/);
  });

  it('lets an Admin replace or remove a secret', () => {
    const { settings, errors } = keepHiddenSecrets(edited({ url: 'https://crm.example/in', secret: 'whsec_new', headers: {} }), stored);
    expect(errors).toEqual([]);
    expect(settings.pipeline.steps[0]!.config).toEqual({ url: 'https://crm.example/in', secret: 'whsec_new', headers: {} });
  });

  it('refuses a placeholder with nothing behind it: a new step, a renamed step, a new header', () => {
    for (const [config, id, message] of [
      [{ url: 'https://x.example/', secret: REDACTED }, 'new-step', /new-step: this step has credentials that are hidden/],
      [{ url: 'https://crm.example/in?token=tok_real_123&team=7', headers: { 'X-Api-Key': REDACTED } }, 'crm', /crm: the header X-Api-Key was hidden/],
      [{ url: 'https://crm.example/in?token=tok_real_123&team=7&key=[redacted]' }, 'crm', /crm: this step has credentials that are hidden/],
      [{ url: 'https://crm.example/in?token=%5Bredacted%5D&team=7' }, 'renamed', /renamed: this step has credentials that are hidden/],
    ] as const) {
      expect(keepHiddenSecrets(edited(config, id), stored).errors.join(' ')).toMatch(message);
    }
  });

  it('never keeps a placeholder that was itself stored (an older save wrote one)', () => {
    const broken = { pipeline: { steps: [{ id: 'crm', config: { secret: REDACTED, headers: { Authorization: REDACTED } } }] } };
    const { errors } = keepHiddenSecrets(edited({ url: 'https://crm.example/in', secret: REDACTED, headers: { Authorization: REDACTED } }), { pipeline: { steps: [{ id: 'crm', config: { ...broken.pipeline.steps[0]!.config, url: 'https://crm.example/in' } }] } });
    expect(errors).toHaveLength(2);
  });

  it('leaves settings without a pipeline, and odd shapes, alone', () => {
    for (const value of [{}, { pipeline: {} }, { pipeline: { steps: 'x' } }, { pipeline: { steps: [null, 'x', { id: 'a' }, { id: 'b', config: 'x' }] } }]) {
      expect(keepHiddenSecrets(structuredClone(value), stored)).toEqual({ settings: value, errors: [] });
    }
    expect(keepHiddenSecrets(edited({ url: 'https://x.example/redacted-reports?x=1' }), undefined).errors).toEqual([]);
  });
});
