import { describe, it, expect } from 'vitest';
import { HOOK_CONTRACT_VERSION, HOOK_EVENTS, hookStage, isHookEvent, kindsFor } from '../../../src/shared/hooks/events.js';
import { applyPatch, checkedInput, cleanHookMessage, parseGateResult, sameJson } from '../../../src/shared/hooks/results.js';
import { HOOK_EVENTS as CLIENT_EVENTS, HOOK_CONTRACT_VERSION as CLIENT_VERSION } from '../../../../packages/client/src/hooks.js';

describe('the hook contract: events', () => {
  it('is version 1 with 38 events, each named <area>:<resource>:<stage>_<action>', () => {
    expect(HOOK_CONTRACT_VERSION).toBe(1);
    expect(HOOK_EVENTS).toHaveLength(38);
    expect(new Set(HOOK_EVENTS).size).toBe(38);
    for (const event of HOOK_EVENTS) expect(event).toMatch(/^(content|forms|notes):[a-z_]+:(before|after)_[a-z]+$/);
    expect(HOOK_EVENTS).toContain('content:page:before_publish');
    expect(HOOK_EVENTS).toContain('forms:submission:after_create');
    expect(HOOK_EVENTS).toContain('forms:review:before_decide');
  });

  it('is the same list in the MIT client package', () => {
    expect([...CLIENT_EVENTS]).toEqual([...HOOK_EVENTS]);
    expect(CLIENT_VERSION).toBe(HOOK_CONTRACT_VERSION);
  });

  it('knows an event from a string that only looks like one', () => {
    expect(isHookEvent('content:page:before_publish')).toBe(true);
    for (const no of ['content:page:before_explode', 'content:media:before_create', 'page.published', 'forms:step:after_run', '', null, 3]) expect(isHookEvent(no)).toBe(false);
  });

  it('gives each event the kinds it takes', () => {
    expect(hookStage('content:page:after_delete')).toBe('after');
    expect(kindsFor('content:page:after_publish')).toEqual(['announce']);
    expect(kindsFor('content:post:before_update')).toEqual(['transform', 'gate']);
    expect(kindsFor('content:collection_item:before_create')).toEqual(['transform', 'gate']);
    expect(kindsFor('forms:submission:before_create')).toEqual(['transform', 'gate']);
    expect(kindsFor('forms:review:before_decide')).toEqual(['transform', 'gate']);
    // Nothing to change: gates only
    for (const event of ['content:page:before_publish', 'content:page:before_unpublish', 'content:post:before_delete', 'forms:step:before_run'] as const) expect(kindsFor(event)).toEqual(['gate']);
    for (const event of HOOK_EVENTS) expect(kindsFor(event).length).toBeGreaterThan(0);
  });
});

describe('the hook contract: results', () => {
  it('accepts exactly { allow, message? } and, from HTTP gates, patch', () => {
    expect(parseGateResult({ allow: true }, { patch: false })).toEqual({ allow: true });
    expect(parseGateResult({ allow: false, message: ' No.\u0007 ' }, { patch: false })).toEqual({ allow: false, message: 'No.' });
    expect(parseGateResult({ allow: true, patch: { fields: { a: 1 } } }, { patch: true })).toEqual({ allow: true, patch: { fields: { a: 1 } } });
    for (const bad of [null, undefined, 'yes', true, [], {}, { allow: 'true' }, { allow: 1 }, { allow: true, extra: 1 }, { allow: true, message: 5 }, { allow: true, message: 'x'.repeat(501) }, { allow: true, patch: [] }, { allow: true, patch: 'x' }]) {
      expect(() => parseGateResult(bad, { patch: true }), JSON.stringify(bad)).toThrow(/not \{ allow, message\? \}/);
    }
    expect(() => parseGateResult({ allow: true, patch: {} }, { patch: false })).toThrow(/only for HTTP gates/);
  });

  it('cleans a message to plain text', () => {
    expect(cleanHookMessage('a\u0000b\tc\u001b[31m')).toBe('a b c [31m');
    expect(cleanHookMessage('   ')).toBeUndefined();
    expect(cleanHookMessage(undefined)).toBeUndefined();
  });

  it('checks a changed input with the same parser and keeps identity and state', () => {
    const parse = (v: unknown) => {
      const o = v as Record<string, unknown>;
      if (Object.keys(o).some((k) => !['slug', 'status', 'fields'].includes(k))) throw new Error('Unrecognized key');
      return o;
    };
    const original = { slug: 'home', status: 'draft', fields: { headline: ' Hi ' } };
    expect(checkedInput(original, { slug: 'home', status: 'draft', fields: { headline: 'Hi' } }, parse, ['slug', 'status'])).toEqual({ slug: 'home', status: 'draft', fields: { headline: 'Hi' } });
    expect(() => checkedInput(original, { ...original, status: 'published' }, parse, ['slug', 'status'])).toThrow('A hook cannot change "status"');
    expect(() => checkedInput(original, { ...original, slug: 'other' }, parse, ['slug', 'status'])).toThrow('A hook cannot change "slug"');
    expect(() => checkedInput(original, { ...original, organizationId: 'org_other' }, parse, ['slug', 'status'])).toThrow('Unrecognized key');
    for (const bad of [null, 'text', [original], 5]) expect(() => checkedInput(original, bad, parse, [])).toThrow('The result is not an object');
    // Dropping a protected key is a change too
    expect(() => checkedInput(original, { status: 'draft', fields: {} }, parse, ['slug'])).toThrow('A hook cannot change "slug"');
  });

  it('compares JSON whatever the key order, and merges a patch one level into fields and answers', () => {
    expect(sameJson({ a: 1, b: { c: [1, 2], d: null } }, { b: { d: null, c: [1, 2] }, a: 1 })).toBe(true);
    expect(sameJson({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
    expect(sameJson(undefined, undefined)).toBe(true);
    expect(applyPatch({ status: 'draft', fields: { a: 1, b: 2 } }, { fields: { b: 3 }, seo: { noindex: true } })).toEqual({ status: 'draft', fields: { a: 1, b: 3 }, seo: { noindex: true } });
    expect(applyPatch({ answers: { name: 'A' } }, { answers: { phone: '1' } })).toEqual({ answers: { name: 'A', phone: '1' } });
    expect(applyPatch({ fields: { a: 1 } }, { fields: 'x' })).toEqual({ fields: 'x' });
  });
});
