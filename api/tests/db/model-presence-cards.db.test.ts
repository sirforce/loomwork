/**
 * Spec 079 §6: being present on a page type changes no page type. A change to the content model asks for the
 * share cards to be brought up to date (spec 070); a heartbeat every ten seconds must not.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const asked = vi.hoisted(() => ({ times: 0 }));
vi.mock('../../src/modules/share-cards/request.js', async (original) => ({
  ...(await original<typeof import('../../src/modules/share-cards/request.js')>()),
  requestShareCards: () => {
    asked.times += 1;
    return Promise.resolve('off' as const);
  },
}));

const { buildApp } = await import('../../src/app.js');
const { setPresenceStore } = await import('../../src/modules/presence/presence.service.js');
const { MemoryPresenceStore } = await import('../../src/modules/presence/presence.store.js');
const { createAccessFixture } = await import('./fixtures.js');

describe('presence on the content model and the share cards (database)', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    setPresenceStore(new MemoryPresenceStore());
  });
  afterAll(async () => {
    setPresenceStore(null);
    await app.close();
  });

  it('a heartbeat, a take-over and a leave ask for no cards; a change does', async () => {
    const fx = await createAccessFixture();
    const headers = fx.as('aAdmin', 'aDev')!;
    const send = (method: 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object) => app.inject({ method, url, headers, ...(payload && { payload }) });
    const made = await send('POST', '/v2/admin/page-types/', { name: 'Tour', slug: 'tour', schema: { fields: [] } });
    expect(made.statusCode, made.body).toBe(201);
    await send('POST', '/v2/admin/components/', { key: 'hero', fields: [] });
    const collection = await send('POST', '/v2/admin/collections/', { name: 'FAQ', key: 'faq', schema: { fields: [] } });
    asked.times = 0;
    const session = 'session-cards-0001';
    for (const base of [`/v2/admin/page-types/${made.json().data.id}/presence`, `/v2/admin/collections/${collection.json().data.id}/presence`, '/v2/admin/components/hero/presence']) {
      expect((await send('POST', `${base}/`, { session, editing: true })).statusCode).toBe(200);
      expect((await send('POST', `${base}/take-over/`, { session })).statusCode).toBe(200);
      expect((await send('DELETE', `${base}/?session=${session}`)).statusCode).toBe(200);
    }
    expect(asked.times).toBe(0);
    expect((await send('PATCH', `/v2/admin/page-types/${made.json().data.id}`, { name: 'Tours' })).statusCode).toBe(200);
    expect(asked.times).toBe(1);
  });
});
