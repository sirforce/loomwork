import { describe, expect, it } from 'vitest';
import { roadmapGroups, specInfo } from '../../src/lib/specs';

describe('specInfo: roadmap entries from the specs', () => {
  it('reads an implemented spec', () => {
    expect(specInfo('implemented/039-seo-sharing-structured-data', '# 039 - SEO, Social Sharing, Structured Data and AEO\n\nPart of…\n\n## Goal\n\nEvery page can carry metadata.\nSecond line.\n\n## Next')).toEqual({
      number: '039',
      title: 'SEO, Social Sharing, Structured Data and AEO',
      status: 'Implemented',
      summary: 'Every page can carry metadata. Second line.',
    });
  });

  it('reads the status line of a pending spec', () => {
    expect(specInfo('052-launch-live-demos', '# 052: Launch, live demos\n\nStatus: in progress (December 2026)\n')).toMatchObject({ number: '052', title: 'Launch, live demos', status: 'In progress', summary: null });
    expect(specInfo('055-x', '# 055: Tooling\n\nStatus: planned for 1.0 (December 2026)')).toMatchObject({ status: 'Planned' });
    expect(specInfo('051-x', '# 051 - Identities\n\nPart of the roadmap. Pending.')).toMatchObject({ status: 'Planned' });
  });

  it('skips files that are not numbered specs, and the overview', () => {
    expect(specInfo('README', '# Specs')).toBeNull();
    expect(specInfo('000-implementation-overview', '# 000 - Implementation Overview')).toBeNull();
  });

  it('groups specs: in progress, planned, then implemented, each by number', () => {
    const g = roadmapGroups([
      { number: '039', title: 'a', status: 'Implemented', summary: null },
      { number: '055', title: 'b', status: 'Planned', summary: null },
      { number: '052', title: 'c', status: 'In progress', summary: null },
      { number: '051', title: 'd', status: 'Planned', summary: null },
    ]);
    expect(g.map((x) => [x.status, x.specs.map((s) => s.number)])).toEqual([
      ['In progress', ['052']],
      ['Planned', ['051', '055']],
      ['Implemented', ['039']],
    ]);
  });
});
