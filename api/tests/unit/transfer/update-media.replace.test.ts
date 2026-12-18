import { describe, it, expect } from 'vitest';
import { replaceUrls } from '../../../src/modules/transfer/update-media.service.js';

describe('replaceUrls (update_media)', () => {
  it('replaces in every string, recursively', () => {
    const map = new Map([['http://old/a.jpg', 'http://new/a.jpg']]);
    expect(replaceUrls({ a: ['x http://old/a.jpg y'], b: { c: 'http://old/a.jpg' }, n: 1 }, map)).toEqual({
      a: ['x http://new/a.jpg y'], b: { c: 'http://new/a.jpg' }, n: 1,
    });
  });

  it('prefers the longest match when one text contains another', () => {
    const map = new Map([
      ['An empty platform under a long canopy', 'An empty platform under a glass canopy'],
      ['An empty platform under a long canopy on steel supports', 'A platform under a steel and glass canopy'],
    ]);
    expect(replaceUrls('An empty platform under a long canopy on steel supports', map)).toBe('A platform under a steel and glass canopy');
    expect(replaceUrls('An empty platform under a long canopy.', map)).toBe('An empty platform under a glass canopy.');
  });

  it('never replaces inside text it has just written', () => {
    const map = new Map([
      ['Old caption text', 'New caption with Old alt words'],
      ['Old alt words', 'Should not appear'],
    ]);
    expect(replaceUrls('Old caption text', map)).toBe('New caption with Old alt words');
  });
});
