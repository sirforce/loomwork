/** A developer guide page, bundled from website/src/content/docs (scripts/bundle-guide.mjs). */
export interface GuidePage {
  id: string;
  title: string;
  description: string;
  body: string;
}

export const GUIDE_URL = 'https://loomwork.link/docs/';

/** The page as Markdown, with its title and canonical URL. */
export function renderGuidePage(p: GuidePage): string {
  const url = p.id === 'index' ? GUIDE_URL : `${GUIDE_URL}${p.id}/`;
  return [`# ${p.title}`, '', `> ${p.description}`, '', `URL: ${url}`, '', p.body, ''].join('\n');
}

/** The whole guide as one document (the same corpus as llms-full.txt). */
export function renderFullGuide(pages: GuidePage[]): string {
  return ['# Loomwork developer guide', '', ...pages.map((p) => `---\n\n${renderGuidePage(p).replace(/^# /, '## ')}`)].join('\n');
}
