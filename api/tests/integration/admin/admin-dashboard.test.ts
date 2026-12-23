import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { resetEnvCache } from '../../../src/config/env.js';
import { resetConfigCache } from '../../../src/config/index.js';
import { hashPassword } from '../../../src/shared/auth/password.js';

// Its history is tested on a real database (tests/db)
vi.mock('../../../src/modules/content-model/history-store.js', async (original) => ({ ...(await original<object>()), recordModel: vi.fn() }));
// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => {
  const prisma = {
    // What a transaction does is tested on a real database (tests/db)
    $transaction: vi.fn((work: (tx: unknown) => unknown) => work(prisma)),
    $executeRaw: vi.fn(),
    component: { findMany: vi.fn(async () => []), upsert: vi.fn() },
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    organization: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    pageType: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    collection: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    author: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
  };
  return { prisma };
});

import { prisma } from '../../../src/shared/database/client.js';
import { resetLoginAttempts } from '../../../src/modules/admin/auth.routes.js';

describe('Admin Dashboard Routes', () => {
  let app: FastifyInstance;
  let adminToken: string;
  let passwordHash: string;

  beforeAll(async () => {
    process.env.LEGACY_ADMIN_AUTH = 'true';
    process.env.JWT_SECRET = 'test-jwt-secret-not-a-known-default-value-32c';
    resetEnvCache();
    resetConfigCache();
    passwordHash = await hashPassword('adminpassword1234');
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  async function loginAsAdmin(): Promise<string> {
    const mockUser = {
      id: 'user-1',
      email: 'admin@example.com',
      organizationId: 'org-1',
      role: 'ADMIN',
      name: 'Admin User',
      password: passwordHash,
      isActive: true,
    };

    vi.mocked(prisma.user.findUnique).mockResolvedValue(mockUser as never);

    const loginResponse = await request(app.server)
      .post('/v2/admin/auth/login')
      .send({ email: 'admin@example.com', password: 'adminpassword1234' });

    return loginResponse.body.token || '';
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    resetLoginAttempts();
    adminToken = await loginAsAdmin();
  });

  describe('Organization Routes', () => {
    describe('GET /v2/admin/organization', () => {
      it('returns organization details', async () => {
        const mockOrg = {
          id: 'org-1',
          name: 'Test Organization',
          slug: 'test-org',
          settings: { locales: ['en'], default_locale: 'en' },
          createdAt: new Date('2024-01-01'),
          updatedAt: new Date('2024-01-01'),
          collectionItemCounter: 0,
        };

        vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrg as never);

        const response = await request(app.server)
          .get('/v2/admin/organization')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        expect(response.body.data.name).toBe('Test Organization');
        expect(response.body.data.slug).toBe('test-org');
        expect(response.body.data.settings).toBeDefined();
      });
    });

    describe('PATCH /v2/admin/organization', () => {
      it('updates organization name', async () => {
        const mockOrg = {
          id: 'org-1',
          name: 'Test Organization',
          slug: 'test-org',
          settings: {},
          createdAt: new Date('2024-01-01'),
        };

        const updatedOrg = { ...mockOrg, name: 'Updated Organization' };

        vi.mocked(prisma.organization.findUnique).mockResolvedValue(mockOrg as never);
        vi.mocked(prisma.organization.update).mockResolvedValue(updatedOrg as never);

        const response = await request(app.server)
          .patch('/v2/admin/organization')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ name: 'Updated Organization' })
          .expect(200);

        expect(response.body.data.name).toBe('Updated Organization');
      });
    });
  });

  describe('User Management Routes', () => {
    describe('GET /v2/admin/users', () => {
      it('lists all users in organization', async () => {
        const mockUsers = [
          {
            id: 'user-1',
            email: 'admin@example.com',
            name: 'Admin User',
            firstName: 'Admin',
            lastName: 'User',
            role: 'ADMIN',
            isActive: true,
            lastLoginAt: null,
            createdAt: new Date('2024-01-01'),
          },
          {
            id: 'user-2',
            email: 'editor@example.com',
            name: 'Editor User',
            firstName: 'Editor',
            lastName: 'User',
            role: 'EDITOR',
            isActive: true,
            lastLoginAt: new Date('2024-01-20'),
            createdAt: new Date('2024-01-15'),
          },
        ];

        vi.mocked(prisma.user.findMany).mockResolvedValue(mockUsers as never);

        const response = await request(app.server)
          .get('/v2/admin/users')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        expect(response.body.data).toHaveLength(2);
        expect(response.body.data[0].email).toBe('admin@example.com');
        expect(response.body.data[1].role).toBe('EDITOR');
      });
    });

    describe('POST /v2/admin/users/invite', () => {
      it('invites a new user', async () => {
        // jwtAuth loads by id; invite looks up by email — keep both working
        vi.mocked(prisma.user.findUnique).mockImplementation(async (args) => {
          const where = (args as { where?: { id?: string; email?: string } })?.where;
          if (where?.email) return null;
          return {
            id: 'user-1',
            email: 'admin@example.com',
            organizationId: 'org-1',
            role: 'ADMIN',
            isActive: true,
            name: 'Admin User',
            password: passwordHash,
          } as never;
        });
        vi.mocked(prisma.user.create).mockResolvedValue({
          id: 'user-new',
          email: 'newuser@example.com',
          name: 'New User',
          firstName: 'New',
          lastName: 'User',
          role: 'EDITOR',
          isActive: true,
          organizationId: 'org-1',
          createdAt: new Date(),
        } as never);

        const response = await request(app.server)
          .post('/v2/admin/users/invite')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            email: 'newuser@example.com',
            first_name: 'New',
            last_name: 'User',
            role: 'EDITOR',
          })
          .expect(201);

        expect(response.body.data.email).toBe('newuser@example.com');
        expect(response.body.data.temporary_password).toBeDefined();
      });

      it('rejects duplicate email', async () => {
        vi.mocked(prisma.user.findUnique).mockImplementation(async (args) => {
          const where = (args as { where?: { id?: string; email?: string } })?.where;
          if (where?.email) return { id: 'existing' } as never;
          return {
            id: 'user-1',
            email: 'admin@example.com',
            organizationId: 'org-1',
            role: 'ADMIN',
            isActive: true,
            name: 'Admin User',
            password: passwordHash,
          } as never;
        });

        const response = await request(app.server)
          .post('/v2/admin/users/invite')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            email: 'existing@example.com',
            first_name: 'New',
            last_name: 'User',
            role: 'EDITOR',
          })
          .expect(409);

        expect(response.body.code).toBe('ALREADY_EXISTS');
      });
    });

    describe('DELETE /v2/admin/users/:id', () => {
      it('deletes a user', async () => {
        vi.mocked(prisma.user.findFirst).mockResolvedValue({
          id: 'user-2',
          role: 'EDITOR',
          organizationId: 'org-1',
        } as never);
        vi.mocked(prisma.user.delete).mockResolvedValue({} as never);

        await request(app.server)
          .delete('/v2/admin/users/user-2')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(204);

        expect(prisma.user.delete).toHaveBeenCalled();
      });

      it('cannot delete organization owner', async () => {
        vi.mocked(prisma.user.findFirst).mockResolvedValue({
          id: 'user-owner',
          role: 'OWNER',
          organizationId: 'org-1',
        } as never);

        const response = await request(app.server)
          .delete('/v2/admin/users/user-owner')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(403);

        expect(response.body.code).toBe('INSUFFICIENT_PERMISSIONS');
      });
    });
  });

  describe('Page Type Routes', () => {
    describe('GET /v2/admin/page-types', () => {
      it('lists all page types', async () => {
        const mockPageTypes = [
          {
            id: 'pt-1',
            name: 'Case Studies',
            slug: 'case-studies',
            schema: { fields: [] },
            createdAt: new Date(),
            updatedAt: new Date(),
            _count: { pages: 5 },
          },
        ];

        vi.mocked(prisma.pageType.findMany).mockResolvedValue(mockPageTypes as never);

        const response = await request(app.server)
          .get('/v2/admin/page-types')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        expect(response.body.data).toHaveLength(1);
        expect(response.body.data[0].name).toBe('Case Studies');
        expect(response.body.data[0].page_count).toBe(5);
      });
    });

    describe('POST /v2/admin/page-types', () => {
      it('creates a new page type', async () => {
        vi.mocked(prisma.pageType.findFirst).mockResolvedValue(null);
        vi.mocked(prisma.pageType.create).mockResolvedValue({
          id: 'pt-new',
          name: 'Products',
          slug: 'products',
          schema: { fields: [{ key: 'title', type: 'short_text', required: true }] },
          organizationId: 'org-1',
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never);

        const response = await request(app.server)
          .post('/v2/admin/page-types')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            name: 'Products',
            slug: 'products',
            schema: { fields: [{ key: 'title', type: 'short_text', required: true }] },
          })
          .expect(201);

        expect(response.body.data.name).toBe('Products');
        expect(response.body.data.slug).toBe('products');
      });
    });

    describe('DELETE /v2/admin/page-types/:id', () => {
      it('cannot delete page type with existing pages', async () => {
        vi.mocked(prisma.pageType.findFirst).mockResolvedValue({
          id: 'pt-1',
          organizationId: 'org-1',
          _count: { pages: 3 },
        } as never);

        const response = await request(app.server)
          .delete('/v2/admin/page-types/pt-1')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(400);

        expect(response.body.message).toContain('Cannot delete page type');
      });
    });
  });

  describe('Collection Routes', () => {
    describe('GET /v2/admin/collections', () => {
      it('lists all collections', async () => {
        const mockCollections = [
          {
            id: 'col-1',
            name: 'Team Members',
            key: 'team-members',
            schema: { fields: [] },
            createdAt: new Date(),
            updatedAt: new Date(),
            _count: { items: 10 },
          },
        ];

        vi.mocked(prisma.collection.findMany).mockResolvedValue(mockCollections as never);

        const response = await request(app.server)
          .get('/v2/admin/collections')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        expect(response.body.data).toHaveLength(1);
        expect(response.body.data[0].name).toBe('Team Members');
        expect(response.body.data[0].item_count).toBe(10);
      });
    });

    describe('POST /v2/admin/collections', () => {
      it('creates a new collection', async () => {
        vi.mocked(prisma.collection.findFirst).mockResolvedValue(null);
        vi.mocked(prisma.collection.create).mockResolvedValue({
          id: 'col-new',
          name: 'Products',
          key: 'products',
          schema: { fields: [{ key: 'name', type: 'short_text', required: true }] },
          organizationId: 'org-1',
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never);

        const response = await request(app.server)
          .post('/v2/admin/collections')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            name: 'Products',
            key: 'products',
            schema: { fields: [{ key: 'name', type: 'short_text', required: true }] },
          })
          .expect(201);

        expect(response.body.data.name).toBe('Products');
        expect(response.body.data.key).toBe('products');
      });
    });
  });

  describe('Author Routes', () => {
    describe('GET /v2/admin/authors', () => {
      it('lists all authors', async () => {
        const mockAuthors = [
          {
            id: 'auth-1',
            slug: 'jane-smith',
            firstName: 'Jane',
            lastName: 'Smith',
            email: 'jane@example.com',
            bio: 'Writer',
            title: 'Editor',
            profileImage: null,
            linkedin: null,
            twitter: null,
            facebook: null,
            instagram: null,
            pinterest: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            _count: { posts: 15 },
          },
        ];

        vi.mocked(prisma.author.findMany).mockResolvedValue(mockAuthors as never);

        const response = await request(app.server)
          .get('/v2/admin/authors')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(200);

        expect(response.body.data).toHaveLength(1);
        expect(response.body.data[0].first_name).toBe('Jane');
        expect(response.body.data[0].post_count).toBe(15);
      });
    });

    describe('POST /v2/admin/authors', () => {
      it('creates a new author', async () => {
        vi.mocked(prisma.author.findFirst).mockResolvedValue(null);
        vi.mocked(prisma.author.create).mockResolvedValue({
          id: 'auth-new',
          slug: 'john-doe',
          firstName: 'John',
          lastName: 'Doe',
          email: 'john@example.com',
          bio: null,
          title: null,
          profileImage: null,
          linkedin: null,
          twitter: null,
          facebook: null,
          instagram: null,
          pinterest: null,
          organizationId: 'org-1',
          createdAt: new Date(),
          updatedAt: new Date(),
        } as never);

        const response = await request(app.server)
          .post('/v2/admin/authors')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            first_name: 'John',
            last_name: 'Doe',
            slug: 'john-doe',
            email: 'john@example.com',
          })
          .expect(201);

        expect(response.body.data.first_name).toBe('John');
        expect(response.body.data.slug).toBe('john-doe');
      });
    });

    describe('DELETE /v2/admin/authors/:id', () => {
      it('cannot delete author with existing posts', async () => {
        vi.mocked(prisma.author.findFirst).mockResolvedValue({
          id: 'auth-1',
          organizationId: 'org-1',
          _count: { posts: 5 },
        } as never);

        const response = await request(app.server)
          .delete('/v2/admin/authors/auth-1')
          .set('Authorization', `Bearer ${adminToken}`)
          .expect(400);

        expect(response.body.message).toContain('Cannot delete author');
      });
    });
  });
});
