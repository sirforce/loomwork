import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: { user: { findUnique: vi.fn(async ({ where }: { where: { id: string } }) => ({ isDemoVisitor: where.id === 'visitor' })) } },
}));

import { refuseDemoVisitor, visitorAreaMessage, VISITOR_AREAS } from '../../../src/lib/demo-visitor-guard';

describe('refuseDemoVisitor (spec 058)', () => {
  it('answers 403 with a clear message for the demo visitor', async () => {
    const res = await refuseDemoVisitor('visitor', 'api-keys');
    expect(res?.status).toBe(403);
    expect(await res?.json()).toEqual({ error: 'API keys are not available in the read-only demo.' });
  });

  it('lets everyone else through', async () => {
    expect(await refuseDemoVisitor('ada', 'api-keys')).toBeNull();
    expect(await refuseDemoVisitor(undefined, 'webhooks')).toBeNull();
  });

  it('names every refused area in its message', () => {
    for (const area of VISITOR_AREAS) expect(visitorAreaMessage(area)).toMatch(/not available in the read-only demo\.$/);
  });
});
