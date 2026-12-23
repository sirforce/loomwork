import { describe, expect, it } from 'vitest';
import { CMSApiError } from '@/lib/cms-api';
import { fieldDifferences, shownValue, staleFrom, staleWords } from '@/lib/stale-draft';
import { itemKey, itemLookup, leaveEnvironment, lockedByOther, modelPresenceBase, newSession, onLeavingEnvironment, others, othersWords, readEvents, type PresenceState } from '@/lib/editing-presence';

describe('stale drafts (spec 076)', () => {
  it('reads the refusal of a stale save, and nothing else as one', () => {
    const refused = new CMSApiError(409, { code: 'STALE_DRAFT', message: 'x', details: { current_version: 7, saved_at: '2026-12-19T14:02:00Z', saved_by: { type: 'person', name: 'ada@example.com' }, changed_fields: ['body', 3, 'title'] } });
    expect(staleFrom(refused)).toEqual({ currentVersion: 7, savedAt: '2026-12-19T14:02:00Z', savedBy: 'ada@example.com', changedFields: ['body', 'title'] });
    expect(staleFrom(new CMSApiError(409, { code: 'CONFLICT', message: 'slug taken' }))).toBeNull();
    expect(staleFrom(new CMSApiError(500, { code: 'STALE_DRAFT' }))).toBeNull();
    expect(staleFrom(new Error('network'))).toBeNull();
    expect(staleFrom(new CMSApiError(409, { code: 'STALE_DRAFT' }))).toEqual({ currentVersion: 0, savedAt: null, savedBy: null, changedFields: [] });
  });

  it('says who and when', () => {
    expect(staleWords({ currentVersion: 2, savedAt: null, savedBy: 'ada@example.com', changedFields: [] }, 'page')).toBe('ada@example.com saved this page while you were editing. Your changes are not saved yet.');
    expect(staleWords({ currentVersion: 2, savedAt: '2026-12-19T14:02:00Z', savedBy: null, changedFields: [] }, 'post')).toMatch(/^Someone saved this post at \d{1,2}:\d{2}\s?[AP]M while you were editing\./);
    expect(staleWords({ currentVersion: 2, savedAt: 'not a date', savedBy: null, changedFields: [] }, 'item')).toBe('Someone saved this item while you were editing. Your changes are not saved yet.');
  });

  it('lists the fields that differ, theirs beside mine, as text a person can compare', () => {
    const labels = [{ key: 'title', label: 'Title' }, { key: 'body', label: 'Body' }, { key: 'tags', label: 'Tags' }];
    const mine = { title: 'About us', body: '<p>We  <strong>bake</strong> bread.</p>', tags: ['a'], extra: 1, same: 'x', blank: '' };
    const theirs = { title: 'About us', body: '<p>We bake cakes.</p>', tags: ['a', 'b'], same: 'x', blank: null };
    expect(fieldDifferences(mine, theirs, labels)).toEqual([
      { key: 'body', label: 'Body', mine: 'We bake bread.', theirs: 'We bake cakes.' },
      { key: 'tags', label: 'Tags', mine: '["a"]', theirs: '["a","b"]' },
      { key: 'extra', label: 'extra', mine: '1', theirs: '(empty)' },
    ]);
    expect(fieldDifferences(mine, mine, labels)).toEqual([]);
    expect(shownValue('x'.repeat(700))).toHaveLength(601);
    expect(shownValue('<p></p>')).toBe('(empty)');
  });
});

describe('editing presence (spec 076)', () => {
  const state = (over: Partial<PresenceState>): PresenceState => ({ present: [], lock: null, heartbeat_seconds: 10, ttl_seconds: 30, ...over });
  const person = (name: string, you = false) => ({ who: { type: 'person' as const, name }, you, editing: false, since: '2026-12-19T00:00:00Z' });

  it('finds an item by its address', () => {
    expect(itemLookup({ type: 'page', pageType: '*', slug: 'about' })).toBe('type=page&page_size=1&slug=about&page_type=*');
    expect(itemLookup({ type: 'post', slug: 'hello' })).toBe('type=post&page_size=1&slug=hello');
    expect(itemLookup({ type: 'collection_item', collection: 'faq', item: 3 })).toBe('type=collection_item&page_size=1&collection=faq&item=3');
  });

  it('knows a page type, a collection and a component by what their routes call them (spec 079)', () => {
    expect(modelPresenceBase({ type: 'model', kind: 'page-types', id: 'cmabc123' })).toBe('/api/cms/admin/page-types/cmabc123/presence/');
    expect(modelPresenceBase({ type: 'model', kind: 'components', id: 'hero_big-2' })).toBe('/api/cms/admin/components/hero_big-2/presence/');
    // Whatever a key holds stays one segment of the address
    expect(modelPresenceBase({ type: 'model', kind: 'components', id: '../x?y#z' })).toBe('/api/cms/admin/components/..%2Fx%3Fy%23z/presence/');
    const keys = [itemKey({ type: 'model', kind: 'page-types', id: 'a' }), itemKey({ type: 'model', kind: 'collections', id: 'a' }), itemKey({ type: 'model', kind: 'components', id: 'a' }), itemKey({ type: 'post', slug: 'a' })];
    expect(new Set(keys).size).toBe(4);
    expect(itemKey({ type: 'page', pageType: '*', slug: 'about' })).toBe(itemLookup({ type: 'page', pageType: '*', slug: 'about' }));
  });

  it('lets open editors leave before the environment is switched, and never waits long for them', async () => {
    const left: string[] = [];
    const stop = onLeavingEnvironment(async () => { left.push('a'); });
    onLeavingEnvironment(() => Promise.reject(new Error('offline')));
    const never = onLeavingEnvironment(() => new Promise<void>(() => undefined));
    const before = Date.now();
    await leaveEnvironment(40);
    expect(left).toEqual(['a']);
    expect(Date.now() - before).toBeLessThan(1000);
    stop();
    never();
    await leaveEnvironment(40);
    expect(left).toEqual(['a']);
  });

  it('makes sessions nobody can guess', () => {
    const a = newSession();
    expect(a).toMatch(/^[0-9a-f]{36}$/);
    expect(newSession()).not.toBe(a);
  });

  it('names the others, each once, and never the reader', () => {
    const s = state({ present: [person('me@example.com', true), person('ada@example.com'), person('ada@example.com'), person('lin@example.com')] });
    expect(others(s)).toEqual(['ada@example.com', 'lin@example.com']);
    expect(others(null)).toEqual([]);
    expect(othersWords([])).toBe('');
    expect(othersWords(['Ada'])).toBe('Ada is also here');
    expect(othersWords(['Ada', 'Lin'])).toBe('Ada and Lin are also here');
    expect(othersWords(['Ada', 'Lin', 'Bo', 'Cy'])).toBe('Ada, Lin and 2 more are also here');
  });

  it('knows when someone else holds the lock', () => {
    expect(lockedByOther(state({ lock: { who: { type: 'person', name: 'Ada' }, you: false, since: '' } }))).toEqual({ type: 'person', name: 'Ada' });
    expect(lockedByOther(state({ lock: { who: { type: 'person', name: 'Me' }, you: true, since: '' } }))).toBeNull();
    expect(lockedByOther(state({}))).toBeNull();
    expect(lockedByOther(null)).toBeNull();
  });

  it('reads whole events from a stream and keeps the rest for later', () => {
    const first = readEvents(': connected\n\nevent: state\ndata: {"present":[]}\n\nevent: saved\ndata: {"vers');
    expect(first.events).toEqual([{ event: 'state', data: { present: [] } }]);
    expect(first.rest).toBe('event: saved\ndata: {"vers');
    const second = readEvents(`${first.rest}ion":3}\n\nevent: broken\ndata: {not json\n\n: ping\n\n`);
    expect(second.events).toEqual([{ event: 'saved', data: { version: 3 } }]);
    expect(second.rest).toBe('');
  });
});
