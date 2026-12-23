/**
 * CHANGELOG.md as /changelog/ shows it. The file in the repository is also the contributors' working log, so it
 * opens with its own "# Changelog" title and a "Spec Implementation Tracking" section (how to record a spec, and
 * the tick list of specs). Neither belongs on the public page: the page has its own h1, and the roadmap lists the
 * specs. The file itself is not changed.
 */
const PROCESS_SECTION = /^##\s+Spec Implementation Tracking\s*$/m;

export function publicChangelog(markdown: string): string {
  let out = markdown.replace(/\r\n/g, '\n').replace(/^#\s+.*\n+/, '');
  const start = PROCESS_SECTION.exec(out);
  if (start) {
    const rest = out.slice(start.index + start[0].length);
    // The section runs to the next h2 (a release heading); a horizontal rule before that heading goes with it.
    const next = /^##\s+/m.exec(rest);
    const tail = next ? rest.slice(next.index) : '';
    out = out.slice(0, start.index) + tail;
  }
  return out;
}
