/**
 * The roadmap's spec table, built from the specifications in the repository (`specs/*.md` are pending,
 * `specs/implemented/*.md` are done; a pending spec's "Status:" line says whether it is in progress).
 */
export type SpecStatus = 'In progress' | 'Planned' | 'Implemented';

export interface SpecInfo {
  number: string;
  title: string;
  status: SpecStatus;
  summary: string | null;
}

/** Planning documents: they track other specs and are not features, so the roadmap does not list them. */
const NOT_FEATURES = new Set(['038']);

/**
 * Summaries that replace a spec's own "Goal" where that text was written before the work and no longer reads true.
 * The specs are the project's record and are not rewritten for the website.
 */
const SUMMARIES: Record<string, string> = {
  '052':
    'Put Loomwork in public: www.loomwork.link runs on Loomwork itself, and seven demo sites show the starters with the sample content on subdomains. Every site has a contact form, privacy-friendly analytics and clear notices.',
};

/** A "Goal" paragraph as one sentence: its Markdown list, if it has one, becomes "a; b." after the lead-in. */
function oneLine(goal: string): string {
  const lead: string[] = [];
  const items: string[] = [];
  for (const raw of goal.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const item = /^[-*+]\s+(.*)$/.exec(line)?.[1];
    if (item !== undefined) items.push(item.replace(/[;.,]\s*$/, ''));
    else if (items.length) items[items.length - 1] += ` ${line.replace(/[;.,]\s*$/, '')}`;
    else lead.push(line);
  }
  const text = [lead.join(' '), items.length ? `${items.join('; ')}.` : ''].filter(Boolean).join(' ');
  return text.replace(/[*_`]/g, '').trim();
}

/** `id` is the path under specs/ without `.md` (e.g. "implemented/039-seo"), `body` the Markdown. */
export function specInfo(id: string, body: string): SpecInfo | null {
  const file = id.split('/').pop() ?? id;
  const number = /^(\d{3})-/.exec(file)?.[1];
  if (!number || number === '000' || NOT_FEATURES.has(number)) return null;
  const h1 = /^#\s+(.+)$/m.exec(body)?.[1] ?? file;
  const title = h1.replace(/^(?:spec\s+)?\d{3}\s*[:\-–]\s*/i, '').trim();
  let status: SpecStatus;
  if (id.startsWith('implemented/')) status = 'Implemented';
  else {
    const line = /^Status:\s*(.+)$/im.exec(body)?.[1]?.toLowerCase() ?? '';
    // "in progress", or a status that reports steps as built or merged while the spec is still open
    status = /progress|\bbuilt\b|\bmerged\b/.test(line) ? 'In progress' : 'Planned';
  }
  const goal = /(?:^|\n)##\s+Goal[ \t]*\n+([\s\S]*?)(?:\n[ \t]*\n|$(?![\s\S]))/.exec(body)?.[1];
  const summary = goal ? (SUMMARIES[number] ?? oneLine(goal)) : null;
  return { number, title, status, summary: summary || null };
}

const ORDER: SpecStatus[] = ['In progress', 'Planned', 'Implemented'];

export function roadmapGroups(specs: SpecInfo[]): Array<{ status: SpecStatus; specs: SpecInfo[] }> {
  return ORDER.map((status) => ({ status, specs: specs.filter((s) => s.status === status).sort((a, b) => a.number.localeCompare(b.number)) })).filter((g) => g.specs.length);
}
