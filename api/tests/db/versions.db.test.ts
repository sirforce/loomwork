/**
 * Version history is scoped to the caller's organization: another tenant's key
 * must not read, compare or restore versions, and reads need a write key
 * because versions include drafts.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { createOrganization } from './fixtures.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

describe('Version history tenant isolation (database)', () => {
  let app: FastifyInstance;
  let orgA: string;
  let orgB: string;
  let writeA: string;
  let readA: string;
  let writeB: string;
  let readB: string;
  let pageId: string;
  let postId: string;
  let itemId: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    orgA = (await createOrganization('org-a')).id;
    orgB = (await createOrganization('org-b')).id;
    writeA = await token(orgA, 'WRITE');
    readA = await token(orgA, 'READ');
    writeB = await token(orgB, 'WRITE');
    readB = await token(orgB, 'READ');

    const page = await prisma.page.create({
      data: {
        organizationId: orgA, slug: 'secret', status: 'DRAFT',
        versions: { create: [
          { locale: 'en', versionNumber: 1, status: 'SUPERSEDED', title: 'Secret v1', fields: { headline: 'tenant A secret one' }, isDraft: false },
          { locale: 'en', versionNumber: 2, status: 'DRAFT', title: 'Secret v2', fields: { headline: 'tenant A secret two' }, isDraft: true },
        ] },
      },
    });
    pageId = page.id;

    const author = await prisma.author.create({ data: { organizationId: orgA, slug: 'ada', firstName: 'Ada', lastName: 'L' } });
    const post = await prisma.post.create({
      data: {
        organizationId: orgA, slug: 'secret-post', status: 'DRAFT', authorId: author.id,
        versions: { create: [
          { locale: 'en', versionNumber: 1, status: 'DRAFT', title: 'Post v1', body: '<p>tenant A secret post</p>', isDraft: true },
          { locale: 'en', versionNumber: 2, status: 'DRAFT', title: 'Post v2', body: '<p>tenant A secret post two</p>', isDraft: true },
        ] },
      },
    });
    postId = post.id;

    const faq = await prisma.collection.create({ data: { organizationId: orgA, key: 'faq', name: 'FAQ', schema: {} } });
    const item = await prisma.collectionItem.create({
      data: {
        organizationId: orgA, collectionId: faq.id, numericId: 1, status: 'DRAFT',
        versions: { create: [
          { locale: 'en', versionNumber: 1, status: 'DRAFT', fields: { question: 'tenant A secret item' }, isDraft: true },
          { locale: 'en', versionNumber: 2, status: 'DRAFT', fields: { question: 'tenant A secret item two' }, isDraft: true },
        ] },
      },
    });
    itemId = item.id;
  });

  const get = (path: string, key: string) => request(app.server).get(path).set('Authorization', `Bearer ${key}`);
  const targets = () => [
    ['page', pageId],
    ['post', postId],
    ['collection_item', itemId],
  ] as const;

  it("does not list, read or compare another organization's versions", async () => {
    for (const [type, id] of targets()) {
      for (const path of [
        `/v2/content/${type}/${id}/versions/`,
        `/v2/content/${type}/${id}/versions/1/`,
        `/v2/content/${type}/${id}/versions/compare/?from=1&to=2`,
      ]) {
        const res = await get(path, writeB);
        expect(res.status, `${path} with tenant B's write key`).toBe(404);
        expect(JSON.stringify(res.body)).not.toContain('tenant A secret');
      }
    }
  });

  it("does not restore another organization's version", async () => {
    for (const [type, id] of targets()) {
      const res = await request(app.server)
        .post(`/v2/content/${type}/${id}/versions/1/restore/`)
        .set('Authorization', `Bearer ${writeB}`)
        .send({ restore_as: 'published' });
      expect(res.status, type).toBe(404);
    }

    expect(await prisma.pageVersion.count({ where: { pageId } })).toBe(2);
    expect(await prisma.postVersion.count({ where: { postId } })).toBe(2);
    expect(await prisma.collectionItemVersion.count({ where: { collectionItemId: itemId } })).toBe(2);
    expect((await prisma.page.findUnique({ where: { id: pageId } }))?.status).toBe('DRAFT');
    expect((await prisma.post.findUnique({ where: { id: postId } }))?.status).toBe('DRAFT');
    expect((await prisma.collectionItem.findUnique({ where: { id: itemId } }))?.status).toBe('DRAFT');
  });

  it('refuses read keys, including the own organization\'s, because versions include drafts', async () => {
    for (const key of [readA, readB]) {
      for (const path of [
        `/v2/content/page/${pageId}/versions/`,
        `/v2/content/page/${pageId}/versions/2/`,
        `/v2/content/page/${pageId}/versions/compare/?from=1&to=2`,
      ]) {
        const res = await request(app.server).get(`${path}${path.includes('?') ? '&' : '?'}auth_token=${key}`);
        expect(res.status, path).toBe(403);
        expect(JSON.stringify(res.body)).not.toContain('tenant A secret');
      }
    }
  });

  it("lists, reads, compares and restores the caller's own versions", async () => {
    const list = await get(`/v2/content/page/${pageId}/versions/`, writeA).expect(200);
    expect(list.body.meta.count).toBe(2);

    const one = await get(`/v2/content/page/${pageId}/versions/1/`, writeA).expect(200);
    expect(one.body.data.data.headline).toBe('tenant A secret one');

    const diff = await get(`/v2/content/page/${pageId}/versions/compare/?from=1&to=2`, writeA).expect(200);
    expect(diff.body.data.summary.modified).toBeGreaterThan(0);

    const restored = await request(app.server)
      .post(`/v2/content/page/${pageId}/versions/1/restore/`)
      .set('Authorization', `Bearer ${writeA}`)
      .send({ restore_as: 'published' });
    expect(restored.status).toBe(202);
    expect(restored.body.new_version_number).toBe(3);
    expect((await prisma.page.findUnique({ where: { id: pageId } }))?.status).toBe('PUBLISHED');
  });

  it('does not expose versions of deleted content', async () => {
    await prisma.page.update({ where: { id: pageId }, data: { deletedAt: new Date() } });
    await get(`/v2/content/page/${pageId}/versions/`, writeA).expect(404);
  });
});
