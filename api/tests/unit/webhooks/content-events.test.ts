import { describe, it, expect, vi, beforeEach } from 'vitest';

const { trigger } = vi.hoisted(() => ({ trigger: vi.fn(async () => {}) }));
vi.mock('../../../src/modules/webhooks/webhooks.service.js', () => ({
  WebhooksService: class {
    trigger = trigger;
  },
}));

import { contentEventName, emitContentEvent } from '../../../src/modules/webhooks/content-events.js';

describe('contentEventName', () => {
  it('names deletions', () => {
    expect(contentEventName('page', { action: 'deleted' })).toBe('page.deleted');
    expect(contentEventName('collection_item', { action: 'deleted' })).toBe('collection_item.deleted');
  });

  it('names publishes and drafts', () => {
    expect(contentEventName('post', { action: 'created', status: 'published' })).toBe('post.published');
    expect(contentEventName('page', { action: 'updated', status: 'draft', previousStatus: 'draft' })).toBe('page.draft');
  });

  it('names a published item going back to draft as unpublished, where the event exists', () => {
    expect(contentEventName('page', { action: 'updated', status: 'draft', previousStatus: 'published' })).toBe('page.unpublished');
    expect(contentEventName('collection_item', { action: 'updated', status: 'draft', previousStatus: 'published' })).toBe('collection_item.unpublished');
    // Posts have no unpublished event: it's a draft save
    expect(contentEventName('post', { action: 'updated', status: 'draft', previousStatus: 'published' })).toBe('post.draft');
  });

  it('treats an update without a status as the current status', () => {
    expect(contentEventName('page', { action: 'updated', previousStatus: 'published' })).toBe('page.published');
  });
});

describe('emitContentEvent', () => {
  beforeEach(() => trigger.mockClear());

  it('triggers subscribed webhooks with the event and data', async () => {
    await emitContentEvent('org-1', 'post', { action: 'created', status: 'published' }, { slug: 'cold-brew' });
    expect(trigger).toHaveBeenCalledWith('org-1', 'post.published', { type: 'post', slug: 'cold-brew' });
  });

  it('never throws: a webhook problem must not fail a content write', async () => {
    trigger.mockRejectedValueOnce(new Error('queue down'));
    const log = { error: vi.fn() };
    await expect(emitContentEvent('org-1', 'page', { action: 'deleted' }, { slug: 'x' }, log)).resolves.toBeUndefined();
    expect(log.error).toHaveBeenCalled();
  });
});
