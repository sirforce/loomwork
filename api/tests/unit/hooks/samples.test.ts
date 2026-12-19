/** The example hooks shipped in samples/hooks load and do what their README says. */
import { describe, it, expect, afterAll } from 'vitest';
import { fileURLToPath } from 'node:url';
import { loadHookModules, type LoadedHooks } from '../../../src/shared/hooks/module-host.js';
import type { HookContext } from '../../../src/shared/hooks/types.js';

const DIR = fileURLToPath(new URL('../../../../samples/hooks', import.meta.url));
const context = (event: HookContext['event']): HookContext => ({ contract: 1, event, id: 'c', environment: { id: 'env', slug: 'dev', name: 'Development', tenant_id: null }, actor: { type: 'api_key', id: 'k' } });

describe('samples/hooks', () => {
  let loaded: LoadedHooks;
  afterAll(async () => loaded?.stop());

  it('all load, with the kinds the README lists', async () => {
    loaded = await loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: 'legal-line.mjs,tidy-phone.mjs,log-publish.mjs' });
    expect(loaded.hooks.map((h) => [h.name, h.kind])).toEqual([['legal-line', 'gate'], ['tidy-phone', 'transform'], ['log-publish', 'announce']]);
  });

  it('legal-line refuses to publish a page whose legal field is empty, whichever way it is published', async () => {
    const gate = loaded.for('content:page:before_publish', 'env')[0]!;
    const ask = (payload: object) => gate.call({ target: { type: 'page', slug: 'terms' }, ...payload } as never, context('content:page:before_publish'));
    const refused = { allow: false, message: 'Add the legal line before publishing this page.' };
    // Published as it is stored (a bulk publish, a schedule, a review's approval)
    expect(await ask({ current: { locale: 'en', fields: { headline: 'Terms', legal: '  ' } } })).toEqual(refused);
    expect(await ask({ current: { locale: 'en', fields: { headline: 'Terms', legal: 'Terms apply.' } } })).toEqual({ allow: true });
    // Published by a write that also changes it: what goes live is the stored page with the write on top
    expect(await ask({ current: { locale: 'en', fields: { legal: '' } }, input: { status: 'published', fields: { legal: 'Terms apply.' } } })).toEqual({ allow: true });
    expect(await ask({ current: { locale: 'en', fields: { legal: 'Terms apply.' } }, input: { status: 'published', fields: { legal: '' } } })).toEqual(refused);
    // A new page created as published
    expect(await ask({ current: null, input: { status: 'published', fields: { legal: '' } } })).toEqual(refused);
    // A page type with no legal field
    expect(await ask({ current: { locale: 'en', fields: { headline: 'About' } } })).toEqual({ allow: true });
  });

  it('tidy-phone changes only the phone answer', async () => {
    const transform = loaded.for('forms:submission:before_create', 'env')[0]!;
    const run = (answers: object) => transform.call({ target: { form: 'contact' }, input: { answers, hidden: { utm_source: 'ad' } } }, context('forms:submission:before_create'));
    expect(await run({ name: 'Ada', phone: ' (555) 010-0100 ' })).toEqual({ answers: { name: 'Ada', phone: '5550100100' }, hidden: { utm_source: 'ad' } });
    expect(await run({ name: 'Ada' })).toEqual({ answers: { name: 'Ada' }, hidden: { utm_source: 'ad' } });
  });
});
