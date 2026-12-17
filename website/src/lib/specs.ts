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

/** `id` is the path under specs/ without `.md` (e.g. "implemented/039-seo"), `body` the Markdown. */
export function specInfo(id: string, body: string): SpecInfo | null {
  const file = id.split('/').pop() ?? id;
  const number = /^(\d{3})-/.exec(file)?.[1];
  if (!number || number === '000') return null;
  const h1 = /^#\s+(.+)$/m.exec(body)?.[1] ?? file;
  const title = h1.replace(/^\d{3}\s*[:\-–]\s*/, '').trim();
  let status: SpecStatus;
  if (id.startsWith('implemented/')) status = 'Implemented';
  else {
    const line = /^Status:\s*(.+)$/im.exec(body)?.[1]?.toLowerCase() ?? '';
    status = line.includes('progress') ? 'In progress' : 'Planned';
  }
  const goal = /(?:^|\n)##\s+Goal[ \t]*\n+([\s\S]*?)(?:\n[ \t]*\n|$(?![\s\S]))/.exec(body)?.[1];
  const summary = goal ? goal.replace(/\s*\n\s*/g, ' ').replace(/[*_`]/g, '').trim() : null;
  return { number, title, status, summary: summary || null };
}

const ORDER: SpecStatus[] = ['In progress', 'Planned', 'Implemented'];

export function roadmapGroups(specs: SpecInfo[]): Array<{ status: SpecStatus; specs: SpecInfo[] }> {
  return ORDER.map((status) => ({ status, specs: specs.filter((s) => s.status === status).sort((a, b) => a.number.localeCompare(b.number)) })).filter((g) => g.specs.length);
}
