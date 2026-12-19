import { describe, it, expect, beforeEach, vi } from 'vitest';

const { findUnique, record } = vi.hoisted(() => ({ findUnique: vi.fn(), record: vi.fn() }));
vi.mock('../../../src/shared/database/client.js', () => ({ prisma: { organization: { findUnique } } }));
vi.mock('../../../src/shared/audit/index.js', () => ({ recordAuditEvent: record }));

import { HookRefusedError, callGate, runAfter, runBefore, setHookSource } from '../../../src/shared/hooks/runner.js';
import { checkedInput } from '../../../src/shared/hooks/results.js';
import { runWithHookActor } from '../../../src/shared/hooks/context.js';
import { HookTimeoutError, type HookContext, type HookPayload, type RunnableHook } from '../../../src/shared/hooks/types.js';

const ORG = 'org_1';
const log = { error: vi.fn() };
type Input = { slug: string; status: string; fields: Record<string, unknown> };
const INPUT: Input = { slug: 'home', status: 'draft', fields: { headline: ' Hi ' } };
const parse = (v: unknown): Input => {
  const o = v as Input;
  const extra = Object.keys(o).filter((k) => !['slug', 'status', 'fields'].includes(k));
  if (extra.length) throw new Error(`Unrecognized key: ${extra[0]}`);
  return o;
};
const check = (candidate: unknown) => checkedInput(INPUT, candidate, parse, ['slug', 'status']);

let hooks: RunnableHook[];
const order: string[] = [];
const hook = (over: Partial<RunnableHook> & { name: string }, answer: unknown | ((payload: HookPayload, context: HookContext) => unknown) = { allow: true }): RunnableHook => ({
  kind: 'gate',
  source: 'module',
  priority: 100,
  timeoutMs: 200,
  failMode: 'closed',
  call: async (payload, context) => {
    order.push(over.name);
    return typeof answer === 'function' ? (answer as (p: HookPayload, c: HookContext) => unknown)(payload, context) : answer;
  },
  ...over,
});
const before = (over: object = {}) => runBefore({ event: 'content:page:before_update', organizationId: ORG, target: { type: 'page', slug: 'home' }, input: INPUT, check, log, ...over });
const audited = () => record.mock.calls.map((c) => [c[0].action, c[0].outcome, c[0].resourceName]);

beforeEach(() => {
  hooks = [];
  order.length = 0;
  record.mockClear();
  log.error.mockClear();
  findUnique.mockReset();
  findUnique.mockResolvedValue({ externalId: 'env_1', slug: 'dev', name: 'Development', tenantExternalId: 'ten_1' });
  setHookSource('test', () => hooks);
});

describe('running hooks before an action', () => {
  it('costs one lookup and changes nothing when no hook applies', async () => {
    expect(await before()).toBe(INPUT);
    expect(record).not.toHaveBeenCalled();
    setHookSource('test', null);
    expect(await before()).toBe(INPUT);
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it('runs transforms by priority then name, then gates by priority then name', async () => {
    hooks = [
      hook({ name: 'gate-b', priority: 5 }),
      hook({ name: 'gate-a', priority: 5 }),
      hook({ name: 'gate-first', priority: -1 }),
      hook({ name: 't-late', kind: 'transform', priority: 900 }, (p) => p.input),
      hook({ name: 't-b', kind: 'transform', priority: 1 }, (p) => p.input),
      hook({ name: 't-a', kind: 'transform', priority: 1 }, (p) => p.input),
      // An announce hook does not belong on a before event
      hook({ name: 'told', kind: 'announce' }),
    ];
    await before();
    expect(order).toEqual(['t-a', 't-b', 't-late', 'gate-first', 'gate-a', 'gate-b']);
  });

  it('gives gates the transformed input, and every hook the context', async () => {
    const seen: Array<{ payload: HookPayload; context: HookContext }> = [];
    hooks = [
      hook({ name: 'trim', kind: 'transform' }, (p) => ({ ...p.input, fields: { headline: 'Hi' } })),
      hook({ name: 'look' }, (payload, context) => {
        seen.push({ payload, context });
        return { allow: true };
      }),
    ];
    const out = await runWithHookActor({ type: 'admin_user', id: 'usr_1', email: 'person@example.com', role: 'EDITOR' }, () => before());
    expect(out).toEqual({ slug: 'home', status: 'draft', fields: { headline: 'Hi' } });
    expect(seen[0]!.payload).toEqual({ target: { type: 'page', slug: 'home' }, input: { slug: 'home', status: 'draft', fields: { headline: 'Hi' } } });
    expect(seen[0]!.context).toMatchObject({ contract: 1, event: 'content:page:before_update', environment: { id: 'env_1', slug: 'dev', name: 'Development', tenant_id: 'ten_1' }, actor: { type: 'admin_user', id: 'usr_1', role: 'EDITOR' } });
    // No address, and nothing that names the organization's internal id
    expect(JSON.stringify(seen[0])).not.toContain('person@example.com');
    expect(JSON.stringify(seen[0])).not.toContain(ORG);
    expect(seen[0]!.context.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('is the system when nobody is acting', async () => {
    let actor: unknown;
    hooks = [hook({ name: 'look' }, (_p, c) => ((actor = c.actor), { allow: true }))];
    await before();
    expect(actor).toEqual({ type: 'system', id: 'system' });
    await before({ actor: { type: 'api_key', id: 'key_1', label: 'cms_write_ab' } });
    expect(actor).toEqual({ type: 'api_key', id: 'key_1' });
  });

  it('stops at the first refusal: 422 with the message, and later hooks are not called', async () => {
    hooks = [hook({ name: 'no', priority: 1 }, { allow: false, message: 'Add the legal line.' }), hook({ name: 'later', priority: 2 })];
    const error = await before().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HookRefusedError);
    expect((error as HookRefusedError).toJSON()).toEqual({ status: 422, code: 'HOOK_REFUSED', message: 'Add the legal line.', details: { hook: 'no', event: 'content:page:before_update' } });
    expect(order).toEqual(['no']);
    expect(audited()).toEqual([['hooks.gate.refused', 'denied', 'no']]);
    // Without a message there is still one that names the hook
    hooks = [hook({ name: 'quiet' }, { allow: false })];
    await expect(before()).rejects.toThrow('This was refused by a hook (quiet).');
  });

  it('audits every gate decision with no payload and no secret', async () => {
    hooks = [hook({ name: 'ok', id: 'gate_1', source: 'gate' }, { allow: true })];
    await before({ actor: { type: 'admin_user', id: 'usr_1', email: 'person@example.com', role: 'ADMIN' } });
    expect(record).toHaveBeenCalledTimes(1);
    const event = record.mock.calls[0]![0];
    expect(event).toMatchObject({ organizationId: ORG, action: 'hooks.gate.allowed', outcome: 'success', resourceType: 'hook', resourceId: 'gate_1', resourceName: 'ok', actorType: 'system', actorLabel: 'hook:ok' });
    expect(event.metadata).toMatchObject({ event: 'content:page:before_update', kind: 'gate', source: 'gate', actor_type: 'admin_user', actor_id: 'usr_1' });
    expect(typeof event.metadata.duration_ms).toBe('number');
    const text = JSON.stringify(event);
    for (const secret of ['Hi', 'headline', 'person@example.com']) expect(text).not.toContain(secret);
  });

  describe('a gate that fails', () => {
    const failures: Array<[string, () => Promise<unknown>, 'timeout' | 'error']> = [
      ['throws', async () => Promise.reject(new Error('boom')), 'error'],
      ['times out', async () => Promise.reject(new HookTimeoutError(200)), 'timeout'],
      ['never answers', () => new Promise(() => {}), 'timeout'],
      ['answers with something else', async () => ({ allow: true, extra: 1 }), 'error'],
      ['answers nothing', async () => undefined, 'error'],
    ];
    it.each(failures)('%s: refused when it fails closed', async (_name, call, why) => {
      hooks = [hook({ name: 'g', timeoutMs: 50, call })];
      const error = (await before().catch((e: unknown) => e)) as HookRefusedError;
      expect(error).toBeInstanceOf(HookRefusedError);
      expect(error.status).toBe(422);
      expect(error.message).toBe(why === 'timeout' ? '"g" did not answer in time, so this was not allowed. Try again, or ask an administrator.' : '"g" could not be asked, so this was not allowed. Try again, or ask an administrator.');
      expect(error.message).not.toContain('boom');
      expect(record.mock.calls[0]![0]).toMatchObject({ action: 'hooks.gate.failed', outcome: 'denied', metadata: { reason: why, fail_mode: 'closed', led_to: 'refused' } });
    });
    it.each(failures)('%s: let through when it fails open, and the next gate still runs', async (_name, call, why) => {
      hooks = [hook({ name: 'g', priority: 1, timeoutMs: 50, failMode: 'open', call }), hook({ name: 'next', priority: 2 })];
      expect(await before()).toEqual(INPUT);
      expect(order).toEqual(['next']);
      expect(record.mock.calls[0]![0]).toMatchObject({ action: 'hooks.gate.failed', outcome: 'failure', metadata: { reason: why, fail_mode: 'open', led_to: 'allowed' } });
      expect(audited()[1]).toEqual(['hooks.gate.allowed', 'success', 'next']);
    });
  });

  describe('a transform', () => {
    const unchanged: Array<[string, unknown | (() => unknown)]> = [
      ['throws', () => { throw new Error('boom'); }],
      ['returns nothing', undefined],
      ['returns a string', 'hello'],
      ['changes the status (publishes)', { ...INPUT, status: 'published' }],
      ['changes the slug', { ...INPUT, slug: 'another' }],
      ['adds a field the API rejects', { ...INPUT, organizationId: 'org_other' }],
      ['names another environment', { ...INPUT, environment: { id: 'env_other' } }],
      ['drops the slug', { status: 'draft', fields: {} }],
    ];
    it.each(unchanged)('that %s leaves the input as it was, and the action goes on', async (_name, answer) => {
      hooks = [hook({ name: 'bad', kind: 'transform', priority: 1 }, typeof answer === 'function' ? (answer as () => unknown) : () => answer), hook({ name: 'gate' })];
      expect(await before()).toEqual(INPUT);
      expect(order).toEqual(['bad', 'gate']);
      expect(audited()[0]).toEqual(['hooks.transform.failed', 'failure', 'bad']);
      expect(log.error).toHaveBeenCalled();
    });

    it('that times out leaves the input as it was', async () => {
      hooks = [hook({ name: 'slow', kind: 'transform', timeoutMs: 30, call: () => new Promise(() => {}) })];
      expect(await before()).toEqual(INPUT);
      expect(record.mock.calls[0]![0].metadata).toMatchObject({ reason: 'timeout' });
    });

    it('builds on the one before it, and a bad one in the middle is skipped', async () => {
      hooks = [
        hook({ name: 'a', kind: 'transform', priority: 1 }, (p) => ({ ...p.input, fields: { ...(p.input!.fields as object), a: 1 } })),
        hook({ name: 'b', kind: 'transform', priority: 2 }, (p) => ({ ...p.input, status: 'published' })),
        hook({ name: 'c', kind: 'transform', priority: 3 }, (p) => ({ ...p.input, fields: { ...(p.input!.fields as object), c: 3 } })),
      ];
      expect(await before()).toEqual({ slug: 'home', status: 'draft', fields: { headline: ' Hi ', a: 1, c: 3 } });
    });

    it('cannot reach the caller\'s objects', async () => {
      hooks = [hook({ name: 'mutates', kind: 'transform' }, (p) => { (p.input!.fields as Record<string, unknown>).headline = 'changed'; (p.target as Record<string, unknown>).slug = 'x'; return undefined; })];
      const target = { type: 'page', slug: 'home' };
      await before({ target });
      expect(INPUT.fields.headline).toBe(' Hi ');
      expect(target.slug).toBe('home');
    });
  });

  describe('an HTTP gate\'s patch', () => {
    it('is merged and checked like a transform\'s result', async () => {
      hooks = [hook({ name: 'g1', source: 'gate', priority: 1 }, { allow: true, patch: { fields: { legal: 'Terms apply' } } }), hook({ name: 'g2', source: 'gate', priority: 2 }, (p) => ({ allow: (p.input!.fields as Record<string, unknown>).legal === 'Terms apply' }))];
      expect(await before()).toEqual({ slug: 'home', status: 'draft', fields: { headline: ' Hi ', legal: 'Terms apply' } });
      expect(record.mock.calls[0]![0].metadata).toMatchObject({ patch: 'applied' });
    });
    it('is dropped when it would change identity or add an unknown field; the allow still stands', async () => {
      for (const patch of [{ status: 'published' }, { slug: 'x' }, { organizationId: 'org_other' }]) {
        record.mockClear();
        hooks = [hook({ name: 'g', source: 'gate' }, { allow: true, patch })];
        expect(await before()).toEqual(INPUT);
        expect(record.mock.calls[0]![0]).toMatchObject({ action: 'hooks.gate.allowed', metadata: { patch: 'dropped' } });
      }
    });
    it('is not accepted from a code gate', async () => {
      hooks = [hook({ name: 'code', source: 'module' }, { allow: true, patch: { fields: { a: 1 } } })];
      await expect(before()).rejects.toBeInstanceOf(HookRefusedError);
    });
    it('is ignored where there is nothing to change', async () => {
      hooks = [hook({ name: 'g', source: 'gate' }, { allow: true, patch: { fields: { a: 1 } } })];
      expect(await runBefore({ event: 'content:page:before_publish', organizationId: ORG, target: { type: 'page', slug: 'home' }, log })).toBeUndefined();
    });
  });

  it('shows a hook the view chosen for it, of the input as it stands after the transforms', async () => {
    const seen: unknown[] = [];
    hooks = [
      hook({ name: 't1', kind: 'transform', priority: 1 }, (p) => ((seen.push(p.input), { ...p.input, fields: { headline: 'One' } }))),
      hook({ name: 't2', kind: 'transform', priority: 2 }, (p) => ((seen.push(p.input), { ...p.input, fields: { ...(p.input!.fields as object), more: 2 } }))),
      hook({ name: 'g', source: 'gate' }, (p) => ((seen.push(p.input), { allow: true }))),
    ];
    const out = await before({ inputFor: (h: RunnableHook, current: Input) => (h.name === 'g' ? { fields: Object.keys(current.fields) } : current) });
    expect(seen).toEqual([INPUT, { ...INPUT, fields: { headline: 'One' } }, { fields: ['headline', 'more'] }]);
    expect(out).toEqual({ ...INPUT, fields: { headline: 'One', more: 2 } });
  });

  it('refuses to run an after event as a before', async () => {
    await expect(runBefore({ event: 'content:page:after_publish', organizationId: ORG, target: {} })).rejects.toThrow('is not a before event');
  });
});

describe('announcing after an action', () => {
  const after = () => runAfter({ event: 'content:page:after_publish', organizationId: ORG, target: { type: 'page', slug: 'home' }, log });

  it('tells every announce hook, and only those', async () => {
    hooks = [hook({ name: 'b', kind: 'announce' }, undefined), hook({ name: 'a', kind: 'announce' }, undefined), hook({ name: 'gate' })];
    await after();
    expect(order.sort()).toEqual(['a', 'b']);
  });

  it('never throws: a hook that throws, never answers, or a lookup that fails is logged', async () => {
    hooks = [hook({ name: 'throws', kind: 'announce', call: async () => Promise.reject(new Error('boom')) }), hook({ name: 'slow', kind: 'announce', timeoutMs: 20, call: () => new Promise(() => {}) }), hook({ name: 'fine', kind: 'announce' }, undefined)];
    await expect(after()).resolves.toBeUndefined();
    expect(order).toEqual(['fine']);
    expect(log.error).toHaveBeenCalledTimes(2);
    findUnique.mockRejectedValueOnce(new Error('database down'));
    await expect(after()).resolves.toBeUndefined();
  });
});

describe('calling one gate by name', () => {
  const context: HookContext = { contract: 1, event: 'forms:step:before_run', id: 'c1', environment: { id: 'env_1', slug: 'dev', name: 'Development', tenant_id: null }, actor: { type: 'system', id: 'system' } };
  it('reports the answer or why there was none, and never throws', async () => {
    expect(await callGate(hook({ name: 'g', source: 'gate' }, { allow: false, message: 'No', patch: { score: 3 } }), { target: {} }, context)).toMatchObject({ ok: true, allow: false, message: 'No', patch: { score: 3 } });
    expect(await callGate(hook({ name: 'g', call: async () => Promise.reject(new Error('boom')) }), { target: {} }, context)).toMatchObject({ ok: false, reason: 'error', error: 'boom' });
    expect(await callGate(hook({ name: 'g', timeoutMs: 20, call: () => new Promise(() => {}) }), { target: {} }, context)).toMatchObject({ ok: false, reason: 'timeout' });
  });
});
