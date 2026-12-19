import { describe, it, expect, afterEach } from 'vitest';
import { fileURLToPath } from 'node:url';
import { defaultHookTimeout, loadHookModules, loadableExtensions, type LoadedHooks } from '../../../src/shared/hooks/module-host.js';
import { HookTimeoutError, type HookContext } from '../../../src/shared/hooks/types.js';

const DIR = fileURLToPath(new URL('./fixtures', import.meta.url));
const context = (event: HookContext['event']): HookContext => ({ contract: 1, event, id: 'call_1', environment: { id: 'env_1', slug: 'dev', name: 'Development', tenant_id: 'ten_1' }, actor: { type: 'api_key', id: 'key_1' } });

describe('code modules: loading', () => {
  let loaded: LoadedHooks | null = null;
  afterEach(async () => {
    await loaded?.stop();
    loaded = null;
  });
  const load = async (enabled: string, extra: Record<string, string> = {}) => (loaded = await loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: enabled, ...extra }));

  it('loads nothing unless modules are named, and never reads a file that is not', async () => {
    expect((await loadHookModules({})).hooks).toEqual([]);
    // The folder holds unlisted.mjs, which throws when read
    expect((await loadHookModules({ HOOKS_DIR: DIR })).hooks).toEqual([]);
    expect((await load('sample.mjs')).hooks.map((h) => h.name)).toEqual(['legal-line', 'trim-headline', 'told']);
  });

  it('reads what each hook declares, with defaults', async () => {
    const { hooks } = await load('sample.mjs, typed.ts', { HOOKS_TIMEOUT_MS: '3000' });
    expect(hooks.find((h) => h.name === 'legal-line')).toEqual({ name: 'legal-line', events: ['content:page:before_publish'], kind: 'gate', priority: 10, timeoutMs: 3000, environments: null, file: 'sample.mjs', index: 0 });
    expect(hooks.find((h) => h.name === 'trim-headline')).toMatchObject({ events: ['content:page:before_create', 'content:page:before_update'], kind: 'transform', priority: 100 });
    expect(hooks.find((h) => h.name === 'told')).toMatchObject({ kind: 'announce', timeoutMs: 500 });
    expect(hooks.find((h) => h.name === 'typed-gate')).toMatchObject({ file: 'typed.ts', environments: ['env_only_here'] });
  });

  it('refuses to start with a module that is listed and wrong, naming the file and the reason', async () => {
    const cases: Array<[string, RegExp]> = [
      ['missing.mjs', /"missing.mjs" is not a file in HOOKS_DIR/],
      ['bad-event.mjs', /bad-event.mjs, hook "x": "content:page:before_explode" is not an event/],
      ['bad-kind.mjs', /content:page:before_publish does not take a transform hook \(it takes: gate\)/],
      ['gate-after.mjs', /content:page:after_publish does not take a gate hook \(it takes: announce\)/],
      ['no-export.mjs', /Hook module no-export.mjs could not be loaded: it does not export "hooks"/],
      ['throws-on-load.mjs', /Hook module throws-on-load.mjs could not be loaded: cannot start/],
      ['no-handle.mjs', /hook "no-handle": "handle" must be a function/],
      ['too-long.mjs', /"timeout_ms" must be a whole number from 1 to 10000/],
      ['sample.mjs,duplicate.mjs', /duplicate.mjs: the name "legal-line" is already used in sample.mjs/],
      ['../fixtures/sample.mjs', /must be a file name in HOOKS_DIR, not a path/],
      ['/etc/passwd', /must be a file name in HOOKS_DIR, not a path/],
      ['.hidden.mjs', /must be a file name in HOOKS_DIR, not a path/],
      ['sample.json', /must end in .js, .mjs or .ts/],
    ];
    for (const [enabled, message] of cases) await expect(loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: enabled }), enabled).rejects.toThrow(message);
    await expect(loadHookModules({ HOOKS_ENABLED: 'sample.mjs' })).rejects.toThrow('HOOKS_DIR is not set');
    await expect(loadHookModules({ HOOKS_DIR: `${DIR}/nowhere`, HOOKS_ENABLED: 'sample.mjs' })).rejects.toThrow('is not a folder');
    await expect(loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: 'sample.mjs', HOOKS_TIMEOUT_MS: '20000' })).rejects.toThrow('HOOKS_TIMEOUT_MS');
  });

  it('knows its default timeout and which files this Node can load', () => {
    expect(defaultHookTimeout({})).toBe(2000);
    expect(defaultHookTimeout({ HOOKS_TIMEOUT_MS: '10000' })).toBe(10_000);
    for (const bad of ['0', '10001', 'soon', '1.5']) expect(() => defaultHookTimeout({ HOOKS_TIMEOUT_MS: bad })).toThrow();
    expect(loadableExtensions({ typescript: 'strip' })).toContain('.ts');
    expect(loadableExtensions({})).toEqual(['.js', '.mjs']);
  });
});

describe('code modules: running', () => {
  let loaded: LoadedHooks;
  afterEach(async () => {
    await loaded?.stop();
  });
  const one = (event: HookContext['event'], name: string, environmentId: string | null = 'env_1') => {
    const hook = loaded.for(event, environmentId).find((h) => h.name === name);
    if (!hook) throw new Error(`no hook ${name} for ${event}`);
    return hook;
  };

  it('calls a gate, a transform and a TypeScript module', async () => {
    loaded = await loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: 'sample.mjs,typed.ts' });
    const gate = one('content:page:before_publish', 'legal-line');
    expect(gate).toMatchObject({ kind: 'gate', source: 'module', priority: 10, failMode: 'closed' });
    expect(await gate.call({ target: { slug: 'home' } }, context('content:page:before_publish'))).toEqual({ allow: true });
    expect(await gate.call({ target: { slug: 'no-legal' } }, context('content:page:before_publish'))).toEqual({ allow: false, message: 'Add the legal line before publishing.' });
    const transform = one('content:page:before_create', 'trim-headline');
    expect(await transform.call({ target: {}, input: { status: 'draft', fields: { headline: '  Hi  ' } } }, context('content:page:before_create'))).toEqual({ status: 'draft', fields: { headline: 'Hi' } });
    expect(await one('content:page:after_publish', 'told').call({ target: {} }, context('content:page:after_publish'))).toBeNull();
    // A hook limited to environments applies only there
    expect(loaded.for('content:post:before_delete', 'env_1')).toEqual([]);
    expect(loaded.for('content:post:before_delete', null)).toEqual([]);
    const typed = one('content:post:before_delete', 'typed-gate', 'env_only_here');
    expect(await typed.call({ target: { slug: 'keep' } }, context('content:post:before_delete'))).toEqual({ allow: false, message: 'This post is kept.' });
  });

  it('gives a module no environment variables and only copies of what it is told', async () => {
    process.env.HOOK_TEST_SECRET = 'must-not-be-visible';
    try {
      loaded = await loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: 'inspect.mjs' });
      const payload = { target: { form: 'contact' } };
      const ctx = context('forms:step:before_run');
      const answer = (await one('forms:step:before_run', 'inspect').call(payload, ctx)) as { message: string };
      expect(JSON.parse(answer.message).env).toEqual([]);
      // What the module did to its copies did not reach ours
      expect(payload).toEqual({ target: { form: 'contact' } });
      expect(ctx.environment.id).toBe('env_1');
    } finally {
      delete process.env.HOOK_TEST_SECRET;
    }
  });

  it('ends a hook that does not answer in time, and starts it again for the next call', async () => {
    loaded = await loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: 'slow.mjs' });
    const started = Date.now();
    await expect(one('content:page:before_delete', 'never').call({ target: {} }, context('content:page:before_delete'))).rejects.toBeInstanceOf(HookTimeoutError);
    expect(Date.now() - started).toBeLessThan(1500);
    // The same module answers again: its thread was started again
    expect(await one('content:page:before_publish', 'quick').call({ target: {} }, context('content:page:before_publish'))).toEqual({ allow: true });
    // Code that never yields is stopped the same way
    await expect(one('content:post:before_publish', 'spin').call({ target: {} }, context('content:post:before_publish'))).rejects.toBeInstanceOf(HookTimeoutError);
    expect(await one('content:page:before_publish', 'quick').call({ target: {} }, context('content:page:before_publish'))).toEqual({ allow: true });
  });

  it('does not block the API while a hook spins', async () => {
    loaded = await loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: 'slow.mjs' });
    const spinning = one('content:post:before_publish', 'spin').call({ target: {} }, context('content:post:before_publish')).catch((e: unknown) => e);
    // Timers on this thread keep firing on time while the hook's thread is busy
    const ticks: number[] = [];
    const t0 = Date.now();
    await new Promise<void>((done) => {
      const timer = setInterval(() => {
        ticks.push(Date.now() - t0);
        if (ticks.length === 5) {
          clearInterval(timer);
          done();
        }
      }, 20);
    });
    expect(ticks[4]).toBeLessThan(400);
    expect(await spinning).toBeInstanceOf(HookTimeoutError);
  });

  it('passes on what a hook threw, and refuses an answer that cannot be sent back', async () => {
    loaded = await loadHookModules({ HOOKS_DIR: DIR, HOOKS_ENABLED: 'slow.mjs' });
    await expect(one('content:page:before_unpublish', 'throws').call({ target: {} }, context('content:page:before_unpublish'))).rejects.toThrow('boom');
    await expect(one('content:post:before_unpublish', 'uncloneable').call({ target: {} }, context('content:post:before_unpublish'))).rejects.toThrow();
    // Still alive afterwards
    expect(await one('content:page:before_publish', 'quick').call({ target: {} }, context('content:page:before_publish'))).toEqual({ allow: true });
  });
});
