import { describe, it, expect } from 'vitest';
import { changedSummary, defaultArrive, defaultSelection, groups, mustTypeName, partLabel, reportSummary, requestOf, stateLabel, type ComparedThing, type Comparison, type Selection, type SyncReport } from '../../../src/lib/environment-sync-view';

const thing = (key: string, state: ComparedThing['state'], kind: ComparedThing['kind'] = 'page'): ComparedThing => ({ key, kind, title: key, detail: '', state, changed: [] });
const comparison = (things: ComparedThing[], targetType = 'PRODUCTION'): Comparison => ({
  things, counts: {} as Comparison['counts'], last_synced_at: null, roles: { source: 'ADMIN', target: 'ADMIN' },
  environments: { source: { id: 'dev', name: 'Development', type: 'DEVELOPMENT' }, target: { id: 'prod', name: 'Production', type: targetType } },
});
const selection = (over: Partial<Selection> = {}): Selection => ({ bring: new Set(), remove: new Set(), resolutions: {}, arrive: 'draft', replace: new Set(), pastSchedules: new Set(), ...over });

describe('sync screen rules', () => {
  it('says each state with the names of the two environments', () => {
    expect(stateLabel('only_source', 'Development', 'Production')).toBe('Not in Production yet');
    expect(stateLabel('target_changed', 'Development', 'Production')).toBe('Changed in Production');
    expect(stateLabel('pending', 'Development', 'Production')).toBe('Waiting in Production as a draft');
  });

  it('names changed parts the way a person would', () => {
    expect(partLabel('en.fields.hero_image')).toBe('hero image (en)');
    expect(partLabel('pt-BR.title')).toBe('title (pt-BR)');
    expect(partLabel('status')).toBe('status');
    expect(changedSummary(['en.title', 'en.fields.a', 'en.fields.b', 'en.fields.c', 'en.fields.d', 'status'])).toBe('title (en), a (en), b (en), c (en) and 2 more');
  });

  it('ticks what is new or changed in the source, and never a removal or something changed in the target', () => {
    const things = [thing('a', 'only_source'), thing('b', 'source_changed'), thing('c', 'different'), thing('d', 'only_target'), thing('e', 'conflict'), thing('f', 'target_changed'), thing('g', 'same'), thing('h', 'pending')];
    expect([...defaultSelection(things)]).toEqual(['a', 'b', 'c']);
  });

  it('groups by kind in a fixed order and hides what is the same unless asked', () => {
    const things = [thing('t', 'only_source', 'page_type'), thing('b', 'same'), thing('a', 'only_source'), thing('m', 'only_source', 'media')];
    expect(groups(things, 'differences').map((g) => `${g.label}:${g.things.map((t) => t.key)}`)).toEqual(['Pages:a', 'Media:m', 'Page types:t']);
    expect(groups(things, 'all')[0]!.things.map((t) => t.key)).toEqual(['a', 'b']);
  });

  it('into Production content waits as a draft by default; elsewhere it arrives as it is', () => {
    expect(defaultArrive({ id: 'p', name: 'Production', type: 'PRODUCTION' })).toBe('draft');
    expect(defaultArrive({ id: 's', name: 'Staging', type: 'STAGING' })).toBe('keep');
  });

  it('sends only what the comparison has, and a thing changed in the target only with a choice for the source', () => {
    const c = comparison([thing('a', 'only_source'), thing('e', 'conflict'), thing('f', 'target_changed'), thing('d', 'only_target'), thing('form:x', 'only_target', 'form')]);
    const body = requestOf(c, selection({ bring: new Set(['a', 'e', 'f', 'gone', 'd']), resolutions: { e: 'source', f: 'target' }, remove: new Set(['d', 'form:x', 'a']) }), 'preview');
    expect(body).toEqual({ action: 'preview', source: 'dev', target: 'prod', items: ['a', 'e'], remove: ['d'], arrive: 'draft', resolutions: { e: 'source' } });
  });

  it('replacing a kind brings all of it and sends the kind, not a list of its removals; other kinds are untouched', () => {
    const c = comparison([thing('a', 'only_source'), thing('b', 'source_changed'), thing('d', 'only_target'), thing('p', 'only_source', 'post'), thing('q', 'only_target', 'post')]);
    const body = requestOf(c, selection({ replace: new Set(['page']), remove: new Set(['d', 'q']) }), 'run', 'Production');
    expect(body).toMatchObject({ items: ['a', 'b'], replace: ['page'], remove: ['q'], typed_name: 'Production' });
    // Every kind at once
    expect(requestOf(c, selection({ replace: new Set(['page', 'post']) }), 'run')).toMatchObject({ items: ['a', 'b', 'p'], replace: ['page', 'post'] });
    expect(requestOf(c, selection({ replace: new Set(['page', 'post']) }), 'run')).not.toHaveProperty('remove');
  });

  it('asks for the name into Production, and anywhere when something is removed', () => {
    const toStaging = comparison([thing('d', 'only_target')], 'STAGING');
    expect(mustTypeName(comparison([]), selection())).toBe(true);
    expect(mustTypeName(toStaging, selection())).toBe(false);
    expect(mustTypeName(toStaging, selection({ remove: new Set(['d']) }))).toBe(true);
    expect(mustTypeName(toStaging, selection({ replace: new Set(['media']) }))).toBe(true);
  });

  it('sums a report up in a sentence', () => {
    const report = (over: Partial<SyncReport>): SyncReport => ({ dry_run: true, arrive: 'draft', created: [], updated: [], unchanged: [], left: [], removed: [], kept: [], history: 0, schedules: { brought: 0, past: [] }, notes: 0, commerce: { price_changes: [], stock_kept: 0, new_variants: [], with_orders: [] }, warnings: [], ...over });
    expect(reportSummary(report({}), 'Production')).toBe('Nothing would change in Production.');
    expect(reportSummary(report({ created: ['a', 'b'], removed: ['c'] }), 'Production')).toBe('In Production: 2 things would be added, 1 thing would be removed. Pages, posts and items arrive as drafts: what is live stays live until someone publishes. Forms, redirects, banners, the theme and types that were ticked take effect at once.');
    expect(reportSummary(report({ dry_run: false, arrive: 'keep', updated: ['a'] }), 'Staging')).toBe('In Staging: 1 thing was updated. Content arrives as it is in the source, published where it is published there.');
  });
});
