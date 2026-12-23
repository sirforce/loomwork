/** How changes to the content model read (spec 079, 4.3). */
import { kindLabel, type FieldDef } from './draft';
import { ModelError, type ModelChanges, type ModelSummary, type ModelVersion } from './client';

export const counted = (n: number, [one, many]: readonly [string, string]): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const quoted = (paths: string[]) => paths.map((p) => `“${p}”`).join(', ');
const ITEMS = ['item', 'items'] as const;

/** One line for each thing a change does to content; none when content stays as it is */
export function changeLines(c: ModelChanges | null): string[] {
  if (!c) return [];
  const label = (r: { path: string; name?: string | null }) => (r.name ? `${r.name} (${r.path})` : r.path);
  const back = new Set((c.restored ?? []).map((r) => r.path));
  return [
    ...c.renamed.map((r) => `${label(r)} becomes “${r.to}”. ${r.items ? `Its value moves in ${counted(r.items, ITEMS)}.` : 'No item has a value in it.'}`),
    ...c.converted.map((r) => `${label(r)} changes from ${kindLabel(r.from).toLowerCase()} to ${kindLabel(r.to).toLowerCase()}. ${r.items ? `Its value is converted in ${counted(r.items, ITEMS)}.` : 'No item has a value in it.'}`),
    // A field that goes and comes back in one change is one whose type is put back: said once
    ...c.retired.filter((r) => !back.has(r.path)).map((r) => (r.items ? `${label(r)} leaves ${counted(r.items, ITEMS)}. The values are kept, and can be put back.` : `${label(r)} is removed. No item has a value in it.`)),
    ...(c.restored ?? []).map((r) => {
      const gone = c.retired.find((x) => x.path === r.path);
      return gone ? `${label(gone)} gets the type it had before, with its value in ${counted(r.items, ITEMS)}.` : `${r.name ? label(r) : `“${r.path}”`} comes back, with its value in ${counted(r.items, ITEMS)}.`;
    }),
    ...(c.added.length ? [`New: ${quoted(c.added)}.`] : []),
  ];
}

const SETTING: Record<string, string> = {
  label: 'label', description: 'help text', placeholder: 'placeholder', required: 'required', options: 'choices', type: 'type', maxLength: 'longest text', min: 'smallest number', max: 'largest number', multiple: 'one or several',
  components: 'components', component: 'component', reference_type: 'what it points to', collection_key: 'what it points to', page_type: 'what it points to', reference: 'what it points to', format: 'format', currency: 'currency', default: 'default', allowedTypes: 'file types',
};
export function summaryLines(s: ModelSummary | null): string[] {
  if (!s) return [];
  const own = s.settings.map((x) => ({ name: 'name', seo: 'SEO settings', description: 'description' })[x] ?? x);
  return [
    ...(s.component ? [`The component “${s.component.from}” is now “${s.component.to}”`] : []),
    ...(s.added.length ? [`Added ${quoted(s.added)}`] : []),
    ...(s.removed.length ? [`Removed ${quoted(s.removed)}`] : []),
    ...s.renamed.map((r) => `Renamed “${r.from}” to “${r.to}”`),
    ...s.changed.map((c) => `Changed “${c.path}”: ${[...new Set(c.settings.map((x) => SETTING[x] ?? x))].join(', ')}`),
    ...(s.reordered.length ? ['Changed the order of fields'] : []),
    ...(own.length ? [`Changed the ${own.join(' and the ')}`] : []),
  ];
}

export function sourceWords(v: Pick<ModelVersion, 'source' | 'restored_from'> & { number?: number }): string {
  if (v.source === 'change' && v.number === 1) return 'Created';
  if (v.source === 'restore') return v.restored_from ? `Restored version ${v.restored_from}` : 'Restored';
  return { start: 'As it was when history began', change: 'Changed', import: 'Imported', sync: 'Copied from another environment', install: 'Set up by the shop' }[v.source];
}
export const when = (iso: string): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** What the API says, with the quotes of the screen: "level" becomes “level”, and `key` loses its code marks */
export const curly = (text: string): string => text.replace(/"([^"]*)"/g, '“$1”').replace(/`([^`]*)`/g, '$1');

/** `fields[1].fields[0].colour` as "Stops → place (colour)": people know a field by its label, not its number */
function placeWords(path: string, fields: FieldDef[] | undefined): string {
  const labels: string[] = [];
  let list = fields;
  let rest = path;
  for (let m = /^fields\[(\d+)\]\.?/.exec(rest); m && list; m = /^fields\[(\d+)\]\.?/.exec(rest)) {
    const field: FieldDef | undefined = list[Number(m[1])];
    if (!field) break;
    labels.push(field.name?.trim() || field.key);
    list = field.fields;
    rest = rest.slice(m[0].length);
  }
  if (!labels.length) return path;
  return `${labels.join(' → ')}${rest ? ` (${rest})` : ''}`;
}

/**
 * Why something was refused, in the words this screen uses. The API speaks to programs ("retired", "purge", "send
 * another `key`"); known refusals are said again by their code, and anything else is passed on as the API said it.
 * `fields`: the definition that was sent, to name the field a problem is in.
 */
export function refusalWords(error: unknown, fields?: FieldDef[]): { message: string; problems: string[] } {
  if (!(error instanceof ModelError)) return { message: error instanceof Error ? error.message : 'Something went wrong. Try again.', problems: [] };
  const said = curly(error.message);
  const problems = error.problems.map((p) => { const at = p.indexOf(': '); return at < 0 ? p : `${placeWords(p.slice(0, at), fields)}${p.slice(at)}`; });
  const first = /“([^”]*)”/.exec(said)?.[1];
  let message = said;
  if (error.code === 'FIELD_KEY_TAKEN') message = `There is a field ${first ? `“${first}” ` : ''}now. Put this one back under another key.`.replace('field now', 'field with this key now');
  else if (error.code === 'RETIRED_FIELDS_INSIDE') {
    message = said.replace(/\bretired\b/g, 'removed')
      .replace(/Restore or purge (it|them) first\./, 'Put $1 back or delete $1 for good under Removed fields first.')
      .replace(/Restore or purge (it|them) before removing /, 'Put $1 back or delete $1 for good under Removed fields before you remove ');
  } else if (error.code === 'COMPONENT_SHARED' || error.code === 'COMPONENT_DIFFERS') {
    message = `The component ${first ? `“${first}” ` : ''}is shared with other page types. Change it under Components, or give this page type its own there with “Make it separate…”.`;
  } else if (error.code === 'STALE_MODEL') {
    message = said.includes('/v2/') ? 'A component this page type shows was changed while you were editing. Nothing was saved.' : said.replace(/ Load it, and make your change again\.$/, '');
  } else if ((error.status === 422 || error.status === 400) && /^invalid request body$/i.test(said)) message = 'This can’t be saved as it is.';
  return { message, problems };
}
