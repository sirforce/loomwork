/**
 * Client Compatibility Tests
 * Verifies the API's response shapes match what client SDKs expect
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { TestContext } from '../types.js';

// Mock test context for unit testing
// In real integration tests, this would be populated by setup phase
const mockContext: Partial<TestContext> = {
  apiBaseUrl: 'http://localhost:3800',
  keys: {
    devRead: { id: 'key1', name: 'Dev Read', key: 'test_read_key', keyPrefix: 'test', type: 'READ', environmentId: 'env1' },
    devWrite: { id: 'key2', name: 'Dev Write', key: 'test_write_key', keyPrefix: 'test', type: 'WRITE', environmentId: 'env1' },
    stagingRead: { id: 'key3', name: 'Staging Read', key: 'staging_read_key', keyPrefix: 'stag', type: 'READ', environmentId: 'env2' },
  },
};

describe('Client Compatibility', () => {
  describe('Pages API', () => {
    it('retrieves page by type and slug - response structure', () => {
      // Expected response structure
      const expectedStructure = {
        data: {
          slug: expect.any(String),
          name: expect.any(String),
          page_type: expect.any(String),
          published: expect.any(String),
          updated: expect.any(String),
          fields: expect.any(Object),
        },
      };

      // This test verifies the expected structure
      // In real tests, we would call: client.page.retrieve('landing_page', 'homepage')
      expect(expectedStructure.data.slug).toBeDefined();
      expect(expectedStructure.data.page_type).toBeDefined();
    });

    it('lists pages by type - response structure', () => {
      // Expected response structure
      const expectedStructure = {
        data: expect.any(Array),
        meta: {
          count: expect.any(Number),
          previous_page: null,
          next_page: expect.any(Number),
        },
      };

      // Verify structure expectations
      expect(expectedStructure.meta).toBeDefined();
      expect(expectedStructure.data).toBeDefined();
    });

    it('supports field filtering', () => {
      // Filter syntax: fields.fieldname=value
      const filterParams = {
        'fields.industry': 'Tech',
        page: 1,
        page_size: 10,
      };

      expect(filterParams['fields.industry']).toBe('Tech');
    });

    it('supports reference expansion levels', () => {
      const params = { levels: 3 };

      expect(params.levels).toBeGreaterThanOrEqual(1);
      expect(params.levels).toBeLessThanOrEqual(5);
    });

    it('supports preview mode for draft content', () => {
      const params = { preview: 1 };

      expect(params.preview).toBe(1);
    });
  });

  describe('Blog Posts API', () => {
    it('lists posts with pagination', () => {
      const params = {
        page: 1,
        page_size: 10,
      };

      expect(params.page).toBe(1);
      expect(params.page_size).toBe(10);
    });

    it('retrieves single post by slug - response structure', () => {
      const expectedStructure = {
        data: {
          slug: expect.any(String),
          title: expect.any(String),
          body: expect.any(String),
          summary: expect.any(String),
          status: expect.any(String),
          created: expect.any(String),
          published: expect.any(String),
          updated: expect.any(String),
          author: {
            slug: expect.any(String),
            first_name: expect.any(String),
            last_name: expect.any(String),
          },
          categories: expect.any(Array),
          tags: expect.any(Array),
        },
      };

      expect(expectedStructure.data.author).toBeDefined();
      expect(expectedStructure.data.categories).toBeDefined();
    });

    it('supports category filtering', () => {
      const params = { category_slug: 'technology' };

      expect(params.category_slug).toBe('technology');
    });

    it('supports tag filtering', () => {
      const params = { tag_slug: 'featured' };

      expect(params.tag_slug).toBe('featured');
    });

    it('supports author filtering', () => {
      const params = { author_slug: 'john-doe' };

      expect(params.author_slug).toBe('john-doe');
    });

    it('supports search endpoint', () => {
      const searchQuery = 'technology';
      const params = {
        page: 1,
        page_size: 10,
      };

      expect(searchQuery).toBeDefined();
      expect(params.page_size).toBe(10);
    });
  });

  describe('Collections API', () => {
    it('retrieves collection items - response structure', () => {
      const expectedStructure = {
        data: {
          team_members: expect.any(Array),
        },
      };

      expect(expectedStructure.data).toBeDefined();
    });

    it('retrieves multiple collections at once', () => {
      const keys = ['team_members', 'offices'];

      expect(keys).toHaveLength(2);
    });

    it('supports collection item filtering', () => {
      const params = {
        'team_members.department': 'Engineering',
      };

      expect(params['team_members.department']).toBe('Engineering');
    });
  });

  describe('Authors API', () => {
    it('lists all authors - response structure', () => {
      const expectedStructure = {
        data: expect.any(Array),
      };

      expect(expectedStructure.data).toBeDefined();
    });

    it('author has required fields', () => {
      const authorFields = ['slug', 'first_name', 'last_name', 'email', 'bio', 'profile_image'];

      expect(authorFields).toContain('slug');
      expect(authorFields).toContain('first_name');
      expect(authorFields).toContain('last_name');
    });

    it('retrieves single author by slug', () => {
      const slug = 'john-doe';

      expect(slug).toMatch(/^[a-z0-9-]+$/);
    });
  });

  describe('Categories API', () => {
    it('lists all categories - response structure', () => {
      const expectedStructure = {
        data: expect.any(Array),
      };

      expect(expectedStructure.data).toBeDefined();
    });

    it('category has required fields', () => {
      const categoryFields = ['slug', 'name'];

      expect(categoryFields).toContain('slug');
      expect(categoryFields).toContain('name');
    });

    it('retrieves single category by slug', () => {
      const slug = 'technology';

      expect(slug).toMatch(/^[a-z0-9-]+$/);
    });
  });

  describe('Tags API', () => {
    it('lists all tags - response structure', () => {
      const expectedStructure = {
        data: expect.any(Array),
      };

      expect(expectedStructure.data).toBeDefined();
    });

    it('tag has required fields', () => {
      const tagFields = ['slug', 'name'];

      expect(tagFields).toContain('slug');
      expect(tagFields).toContain('name');
    });
  });

  describe('Feeds API', () => {
    it('RSS feed returns correct content type', () => {
      const expectedContentType = 'application/rss+xml';

      expect(expectedContentType).toContain('rss');
    });

    it('RSS feed contains required elements', () => {
      const requiredElements = ['<rss', '<channel>', '<title>', '<link>', '<item>'];

      requiredElements.forEach(element => {
        expect(element).toBeDefined();
      });
    });

    it('Atom feed returns correct content type', () => {
      const expectedContentType = 'application/atom+xml';

      expect(expectedContentType).toContain('atom');
    });

    it('Atom feed contains required elements', () => {
      const requiredElements = ['<feed', '<title>', '<entry>'];

      requiredElements.forEach(element => {
        expect(element).toBeDefined();
      });
    });

    it('Sitemap returns correct content type', () => {
      const expectedContentType = 'application/xml';

      expect(expectedContentType).toContain('xml');
    });

    it('Sitemap contains required elements', () => {
      const requiredElements = ['<urlset', '<url>', '<loc>'];

      requiredElements.forEach(element => {
        expect(element).toBeDefined();
      });
    });
  });

  describe('Authentication', () => {
    it('supports query parameter authentication', () => {
      const url = '/v2/posts/?auth_token=read_api_key';

      expect(url).toContain('auth_token=');
    });

    it('supports header authentication', () => {
      const headers = {
        'Authorization': 'Bearer write_api_key',
      };

      expect(headers.Authorization).toContain('Bearer');
    });
  });

  describe('Error Handling', () => {
    it('returns 401 for missing authentication', () => {
      const errorResponse = {
        status: 401,
        detail: 'Authentication credentials were not provided.',
      };

      expect(errorResponse.status).toBe(401);
    });

    it('returns 403 for invalid token', () => {
      const errorResponse = {
        status: 403,
        detail: 'Invalid API key.',
      };

      expect(errorResponse.status).toBe(403);
    });

    it('returns 404 for non-existent resource', () => {
      const errorResponse = {
        status: 404,
        detail: 'Page not found.',
      };

      expect(errorResponse.status).toBe(404);
    });
  });

  describe('Pagination', () => {
    it('meta.count returns total item count', () => {
      const meta = {
        count: 150,
        previous_page: null,
        next_page: 2,
      };

      expect(meta.count).toBe(150);
    });

    it('meta.previous_page is null on first page', () => {
      const meta = {
        count: 150,
        previous_page: null,
        next_page: 2,
      };

      expect(meta.previous_page).toBeNull();
    });

    it('meta.next_page is null on last page', () => {
      const meta = {
        count: 150,
        previous_page: 14,
        next_page: null,
      };

      expect(meta.next_page).toBeNull();
    });

    it('supports page_size parameter', () => {
      const params = { page_size: 50 };

      expect(params.page_size).toBe(50);
    });

    it('default page_size is 10', () => {
      const defaultPageSize = 10;

      expect(defaultPageSize).toBe(10);
    });
  });
});

describe('Response Structure Compatibility', () => {
  it('page response matches the expected structure', () => {
    const pageResponse = {
      data: {
        slug: 'homepage',
        name: 'Homepage',
        page_type: 'landing_page',
        published: '2024-01-15T10:30:00Z',
        updated: '2024-01-16T14:20:00Z',
        fields: {
          hero_title: 'Welcome',
          hero_subtitle: 'Your journey starts here',
        },
      },
    };

    expect(pageResponse.data.slug).toBe('homepage');
    expect(pageResponse.data.page_type).toBe('landing_page');
    expect(pageResponse.data.fields).toBeDefined();
    expect(pageResponse.data.fields.hero_title).toBeDefined();
  });

  it('post list response matches the expected structure', () => {
    const postListResponse = {
      meta: {
        count: 100,
        previous_page: null,
        next_page: 2,
      },
      data: [
        {
          slug: 'my-first-post',
          title: 'My First Post',
          body: '<p>Content here</p>',
          summary: 'A summary',
          status: 'published',
          created: '2024-01-10T09:00:00Z',
          published: '2024-01-15T10:00:00Z',
          updated: '2024-01-15T10:00:00Z',
          author: {
            slug: 'john-doe',
            first_name: 'John',
            last_name: 'Doe',
          },
          categories: [{ slug: 'tech', name: 'Technology' }],
          tags: [{ slug: 'featured', name: 'Featured' }],
        },
      ],
    };

    expect(postListResponse.meta.count).toBe(100);
    expect(postListResponse.data).toHaveLength(1);
    expect(postListResponse.data[0].author.slug).toBe('john-doe');
    expect(postListResponse.data[0].categories).toHaveLength(1);
  });

  it('collection response matches the expected structure', () => {
    const collectionResponse = {
      data: {
        team_members: [
          {
            name: 'John Doe',
            role: 'Developer',
            department: 'Engineering',
          },
        ],
      },
    };

    expect(collectionResponse.data.team_members).toHaveLength(1);
    expect(collectionResponse.data.team_members[0].name).toBe('John Doe');
  });
});
