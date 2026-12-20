import { describe, it, expect } from 'vitest';
import { sameAsLatest } from '../../../src/modules/versions/same-as-latest.js';

const live = { seo: { title: 'T' }, status: 'PUBLISHED' as const, isDraft: false };
const draft = { seo: { title: 'T' }, status: 'DRAFT' as const, isDraft: true };

describe('whether a save records a new version', () => {
  it('a draft save that changes nothing over a live version records nothing', () => {
    // What an editor sends when it saves a page that was only opened
    expect(sameAsLatest(live, [], undefined, 'DRAFT', true)).toBe(true);
    expect(sameAsLatest(live, [], { title: 'T' }, 'DRAFT', true)).toBe(true);
  });

  it('a draft save that changes a field or an SEO value does', () => {
    expect(sameAsLatest(live, ['body'], undefined, 'DRAFT', true)).toBe(false);
    expect(sameAsLatest(live, [], { title: 'Other' }, 'DRAFT', true)).toBe(false);
  });

  it('publishing a draft is a change even when the text is the same', () => {
    expect(sameAsLatest(draft, [], undefined, 'PUBLISHED', false)).toBe(false);
  });

  it('a repeated save in the same state records nothing; the first version always does', () => {
    expect(sameAsLatest(draft, [], undefined, 'DRAFT', true)).toBe(true);
    expect(sameAsLatest(live, [], undefined, 'PUBLISHED', false)).toBe(true);
    expect(sameAsLatest(null, [], undefined, 'DRAFT', true)).toBe(false);
    expect(sameAsLatest(undefined, [], undefined, 'PUBLISHED', false)).toBe(false);
  });
});
