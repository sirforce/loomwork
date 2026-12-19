import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    page: { findFirst: vi.fn() },
    collectionItem: { findFirst: vi.fn() },
    // Spec 073: the expander asks once whether the environment has anything restricted (here: no)
    $queryRaw: vi.fn(async () => [{ any: false }]),
  },
}));

import { prisma } from '../../../src/shared/database/client.js';
import {
  ReferenceExpander,
  DEFAULT_EXPAND_NODE_BUDGET,
} from '../../../src/modules/content/expand-references.js';

describe('ReferenceExpander output budget', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reuses one expansion of the same page and stays under the node budget', async () => {
    vi.mocked(prisma.page.findFirst).mockResolvedValue({
      slug: 'b',
      pageType: { slug: 'page', schema: { fields: [] } },
      versions: [{ locale: 'en', title: 'B', fields: { title: 'B' } }],
    } as never);

    const expander = new ReferenceExpander({ organizationId: 'org', locale: 'en', preview: false });
    const fields: Record<string, unknown> = {};
    for (let i = 0; i < 200; i++) fields[`r${i}`] = '/v2/pages/page/b/';
    const schema = {
      fields: Object.keys(fields).map((key) => ({ key, type: 'reference', reference_type: 'page' })),
    };
    const out = await expander.expand(fields, schema, 2);
    expect(prisma.page.findFirst).toHaveBeenCalledTimes(1);
    expect(out.r0).toBe(out.r1);
    expect((out.r0 as { slug: string }).slug).toBe('b');
  });

  it('stops expanding once the node budget is exhausted', async () => {
    vi.mocked(prisma.page.findFirst).mockImplementation(async (args: { where?: { slug?: string } }) => {
      const slug = args.where?.slug ?? 'p';
      return {
        slug,
        pageType: { slug: 'page', schema: { fields: [] } },
        versions: [{ locale: 'en', title: slug, fields: {} }],
      } as never;
    });

    const expander = new ReferenceExpander({
      organizationId: 'org',
      locale: 'en',
      preview: false,
      maxNodes: DEFAULT_EXPAND_NODE_BUDGET,
    });
    const count = DEFAULT_EXPAND_NODE_BUDGET + 50;
    const fields: Record<string, unknown> = {};
    for (let i = 0; i < count; i++) fields[`r${i}`] = `/v2/pages/page/p${i}/`;
    const schema = {
      fields: Object.keys(fields).map((key) => ({ key, type: 'reference', reference_type: 'page' })),
    };
    const out = await expander.expand(fields, schema, 2);
    const expanded = Object.values(out).filter((v) => v && typeof v === 'object');
    const leftAsPath = Object.values(out).filter((v) => typeof v === 'string');
    expect(expanded.length).toBeLessThanOrEqual(DEFAULT_EXPAND_NODE_BUDGET);
    expect(leftAsPath.length).toBeGreaterThan(0);
  });
});
