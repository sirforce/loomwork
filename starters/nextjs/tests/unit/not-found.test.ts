import { afterEach, describe, expect, it, vi } from 'vitest';

/** A 404 has a title of its own: "Page not found | <site>" (the head is what Next.js renders on the server). */
describe('not-found metadata', () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock('@/lib/cms');
  });

  it('names the site, reading the index the request already loaded', async () => {
    const getIndex = vi.fn(async () => ({ name: 'Ember & Oak Coffee' }));
    const getPublishedIndex = vi.fn();
    vi.doMock('@/lib/cms', () => ({ getIndex, getPublishedIndex }));
    const { generateMetadata } = await import('../../src/app/[lang]/not-found');
    expect(await generateMetadata()).toEqual({ title: 'Page not found | Ember & Oak Coffee' });
    expect(getIndex).toHaveBeenCalledTimes(1);
    expect(getPublishedIndex).not.toHaveBeenCalled();
  });

  it('still has a title when the API cannot be reached', async () => {
    vi.doMock('@/lib/cms', () => ({ getIndex: vi.fn(async () => Promise.reject(new Error('down'))) }));
    const { generateMetadata } = await import('../../src/app/[lang]/not-found');
    expect(await generateMetadata()).toEqual({ title: 'Page not found' });
  });
});
