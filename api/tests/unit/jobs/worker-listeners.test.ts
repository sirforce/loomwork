import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

describe('what the worker process hears of (spec 083)', () => {
  it('a save made by the worker (a scheduled publish) is passed on to whoever has the item open', async () => {
    // Nothing listens until the worker's listeners are loaded: the API registers its own through its routes
    const stale = await import('../../../src/modules/versions/stale.js');
    const presence = await import('../../../src/modules/presence/presence.service.js');
    const published: Array<{ key: string; event: unknown }> = [];
    presence.setPresenceStore({ publish: vi.fn(async (key: string, event: unknown) => void published.push({ key, event })) } as never);
    stale.onContentSaved(null);
    stale.announceSaved({ organizationId: 'org-1', kind: 'page', id: 'page-1', locale: 'en', version: 3, saved_by: null });
    expect(published).toHaveLength(0);

    const { registerWorkerListeners } = await import('../../../src/jobs/listeners.js');
    registerWorkerListeners();
    stale.announceSaved({ organizationId: 'org-1', kind: 'page', id: 'page-1', locale: 'en', version: 3, saved_by: { type: 'system', name: 'Loomwork' } });
    await vi.waitFor(() => expect(published).toHaveLength(1));
    expect(published[0]).toEqual({ key: expect.stringContaining('org-1:PAGE:page-1'), event: { type: 'saved', version: 3, locale: 'en', saved_by: { type: 'system', name: 'Loomwork' } } });
    presence.setPresenceStore(null as never);
  });

  it('the worker entry registers them when it starts', () => {
    const entry = readFileSync(path.join(__dirname, '../../../src/jobs/worker.ts'), 'utf8');
    expect(entry).toMatch(/import \{ registerWorkerListeners \} from '\.\/listeners\.js';/);
    expect(entry).toMatch(/^registerWorkerListeners\(\);$/m);
  });
});
