import { describe, expect, it } from 'vitest';
import { publicChangelog } from '../../src/lib/changelog';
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

describe('specInfo: titles, summaries and statuses read as a visitor would expect', () => {
  it('drops a "Spec NNN:" prefix from the title', () => {
    expect(specInfo('064-backups', '# Spec 064: Complete backups\n\nStatus: in progress')).toMatchObject({ number: '064', title: 'Complete backups', status: 'In progress' });
  });

  it('writes a list in the goal as a sentence, without Markdown dashes', () => {
    const body = '# 054: Agents\n\nStatus: planned\n\n## Goal\n\nTwo things make that possible:\n- clear instructions in every codebase;\n- an MCP server for the model.\n\n## 1. Next';
    expect(specInfo('054-agents', body)?.summary).toBe('Two things make that possible: clear instructions in every codebase; an MCP server for the model.');
  });

  it('counts a spec whose status says steps are built as in progress', () => {
    expect(specInfo('079-x', '# Spec 079: Editor\n\nStatus: **step 1** is built, merged and deployed. Open: one thing.')).toMatchObject({ status: 'In progress' });
  });

  it('leaves out the launch planning document, which is not a feature', () => {
    expect(specInfo('038-open-source-launch-roadmap', '# 038 - Open Source Launch Roadmap')).toBeNull();
  });

  it('describes the launch spec as it stands, not as it was planned', () => {
    const s = specInfo('052-launch-live-demos', '# 052: Launch\n\nStatus: in progress\n\n## Goal\n\nFive demo sites. The repository becomes public.\n');
    expect(s?.summary).toMatch(/seven demo sites/);
    expect(s?.summary).not.toMatch(/becomes public|[Ff]ive demo/);
  });
});

describe('publicChangelog: CHANGELOG.md as the public page shows it', () => {
  const md = '# Changelog\n\nAll notable changes.\n\n## Spec Implementation Tracking\n\nFollow TDD.\n\n### Implemented Specs\n\n- [x] **001** - Setup\n\n---\n\n## [Unreleased]\n\n### Spec 079\n\n- A change.\n\n## [0.1.0]\n\n- First.\n';
  it('drops the file\'s own h1 and the contributor process section, and keeps every release', () => {
    const out = publicChangelog(md);
    expect(out).not.toMatch(/^# /m);
    expect(out).not.toMatch(/Spec Implementation Tracking|Follow TDD|Implemented Specs|\*\*001\*\*/);
    expect(out).toMatch(/All notable changes\./);
    expect(out).toMatch(/## \[Unreleased\]\n\n### Spec 079\n\n- A change\.\n\n## \[0\.1\.0\]/);
    expect(out).not.toMatch(/^---$/m);
  });
  it('leaves a file without that section alone, apart from the h1', () => {
    expect(publicChangelog('# Changelog\n\nIntro.\n\n## [1.0.0]\n\n- X\n')).toBe('Intro.\n\n## [1.0.0]\n\n- X\n');
  });
});
