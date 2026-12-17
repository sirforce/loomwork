import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lighthouseTargets, summarise, failingAudits } from '../showcase/lighthouse.mjs';

const manifest = JSON.parse(readFileSync(new URL('../showcase/showcase.json', import.meta.url), 'utf8'));

test('targets every site: public https hosts, or local ports (with overrides)', () => {
  const pub = lighthouseTargets(manifest, { local: false });
  assert.equal(pub.length, manifest.tenants.length);
  assert.ok(pub.every((t) => t.url.startsWith('https://') && t.url.endsWith('/')));
  const loc = lighthouseTargets(manifest, { local: true, ports: 'www=4508,coffee=4509' });
  assert.equal(loc.find((t) => t.site === 'www').url, 'http://localhost:4508/');
  assert.equal(loc.find((t) => t.site === 'coffee').url, 'http://localhost:4509/');
  assert.deepEqual(lighthouseTargets(manifest, { local: true, only: 'dj,launch' }).map((t) => t.site), ['dj', 'launch']);
});

const report = {
  categories: {
    performance: { score: 0.71, auditRefs: [{ id: 'largest-contentful-paint', weight: 25 }] },
    accessibility: { score: 0.96, auditRefs: [{ id: 'color-contrast', weight: 7 }] },
    'best-practices': { score: 1, auditRefs: [] },
    seo: { score: 1, auditRefs: [{ id: 'meta-description', weight: 1 }] },
  },
  audits: {
    'largest-contentful-paint': { title: 'Largest Contentful Paint', score: 0.2, displayValue: '5.9 s' },
    'cumulative-layout-shift': { displayValue: '0' },
    'total-blocking-time': { displayValue: '0 ms' },
    'color-contrast': { title: 'Background and foreground colors do not have a sufficient contrast ratio.', score: 0 },
    'meta-description': { title: 'Document has a meta description', score: 1 },
  },
};

test('summarise turns a report into rounded category scores and key metrics', () => {
  assert.deepEqual(summarise(report), { performance: 71, accessibility: 96, 'best-practices': 100, seo: 100, lcp: '5.9 s', cls: '0', tbt: '0 ms' });
});

test('failingAudits lists weighted audits scoring under 90, by category', () => {
  assert.deepEqual(failingAudits(report), [
    { category: 'performance', id: 'largest-contentful-paint', title: 'Largest Contentful Paint', value: '5.9 s' },
    { category: 'accessibility', id: 'color-contrast', title: 'Background and foreground colors do not have a sufficient contrast ratio.', value: '' },
  ]);
});
