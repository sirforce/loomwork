/**
 * Content writes queue webhook deliveries for subscribed webhooks.
 */
import { describe, it, expect, beforeEach, vi, afterAll } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { createOrganization, createPageType } from './fixtures.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

describe('webhooks fire on content changes (database)', () => {
  let write: string;

  beforeEach(async () => {
    add.mockClear();
    const org = await createOrganization();
    await createPageType(org.id);
    write = generateApiToken('WRITE');
    await prisma.apiToken.create({ data: { name: 'w', token: hashToken(write), tokenPrefix: write.slice(0, 12), type: 'WRITE', organizationId: org.id } });
    await prisma.webhook.create({ data: { organizationId: org.id, name: 'Deploy', url: 'https://hooks.example/deploy', events: ['PAGE_ALL'], isActive: true } });
    // An inactive webhook and one for posts only must not receive page events
    await prisma.webhook.create({ data: { organizationId: org.id, name: 'Off', url: 'https://hooks.example/off', events: ['PAGE_ALL'], isActive: false } });
    await prisma.webhook.create({ data: { organizationId: org.id, name: 'Posts', url: 'https://hooks.example/posts', events: ['POST_ALL'], isActive: true } });
  });

  const events = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);
  const auth = () => ({ authorization: `Bearer ${write}` });

  it('queues published, unpublished and deleted events for subscribed webhooks', async () => {
    let res = await app.inject({ method: 'POST', url: '/v2/pages/', headers: auth(), payload: { page_type: 'landing-page', slug: 'home', status: 'published', fields: { headline: 'Hi' } } });
    expect(res.statusCode).toBe(202);

    res = await app.inject({ method: 'PATCH', url: '/v2/pages/landing-page/home/', headers: auth(), payload: { status: 'draft' } });
    expect(res.statusCode).toBe(202);

    res = await app.inject({ method: 'DELETE', url: '/v2/pages/landing-page/home/', headers: auth() });
    expect(res.statusCode).toBe(204);

    expect(events()).toEqual(['page.published', 'page.unpublished', 'page.deleted']);
    const payload = (add.mock.calls[0]![1] as { payload: { data: unknown } }).payload;
    expect(payload.data).toMatchObject({ type: 'page', slug: 'home', page_type: 'landing-page' });
  });
});
