/** Settings → Hooks (spec 067): types of the API's replies and the small rules the page uses. */

export interface HookEventInfo {
  name: string;
  kinds: Array<'announce' | 'transform' | 'gate'>;
  /** Whether an HTTP gate can be set on it */
  gate: boolean;
}

export interface CodeHook {
  name: string;
  events: string[];
  kind: 'announce' | 'transform' | 'gate';
  priority: number;
  timeout_ms: number;
  file: string;
}

export interface Gate {
  id: string;
  name: string;
  events: string[];
  url: string;
  timeout_ms: number;
  fail_mode: 'closed' | 'open';
  priority: number;
  include_answers: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  /** Only in the reply to a create or a rotate */
  secret?: string;
}

export interface HooksOverview {
  contract: number;
  events: HookEventInfo[];
  code_hooks: CodeHook[];
  gates: Gate[];
}

export interface GateTestResult {
  event: string;
  sample: boolean;
  ok: boolean;
  duration_ms: number;
  allow?: boolean;
  message?: string;
  patch?: Record<string, unknown>;
  reason?: 'timeout' | 'error';
  error?: string;
}

export interface GateForm {
  name: string;
  url: string;
  events: string[];
  timeout_ms: number;
  fail_mode: 'closed' | 'open';
  priority: number;
  include_answers: boolean;
}

export const EMPTY_GATE: GateForm = { name: '', url: '', events: [], timeout_ms: 2000, fail_mode: 'closed', priority: 100, include_answers: false };

const AREA_LABELS: Record<string, string> = {
  'content:page': 'Pages',
  'content:post': 'Blog posts',
  'content:collection_item': 'Collection items',
  'forms:submission': 'Form responses',
  'forms:review': 'Form reviews',
  'notes:note': 'Review notes',
};

const ACTION_LABELS: Record<string, string> = {
  before_create: 'Before it is created',
  before_update: 'Before it is changed',
  before_publish: 'Before it is published',
  before_unpublish: 'Before it is unpublished',
  before_delete: 'Before it is deleted',
  before_decide: 'Before a decision is applied',
};

/** The events a gate can be set on, grouped for the form: Pages, Blog posts, ... */
export function gateEventGroups(events: HookEventInfo[]): Array<{ label: string; events: Array<{ name: string; label: string }> }> {
  const groups = new Map<string, Array<{ name: string; label: string }>>();
  for (const event of events.filter((e) => e.gate)) {
    const [area, resource, action = ''] = event.name.split(':');
    const key = `${area}:${resource}`;
    const label = AREA_LABELS[key] ?? key;
    const list = groups.get(label) ?? [];
    list.push({ name: event.name, label: key === 'forms:submission' && action === 'before_create' ? 'Before it is stored' : (ACTION_LABELS[action] ?? action) });
    groups.set(label, list);
  }
  return [...groups.entries()].map(([label, list]) => ({ label, events: list }));
}

export const hasFormsEvent = (events: string[]) => events.some((e) => e.startsWith('forms:'));

/** What a person can fix before saving; empty when the form can be sent */
export function gateFormProblems(form: GateForm): string[] {
  const problems: string[] = [];
  if (!form.name.trim()) problems.push('Give the gate a name.');
  if (!/^https?:\/\/\S+$/i.test(form.url.trim())) problems.push('The address must start with https://');
  if (!Number.isInteger(form.timeout_ms) || form.timeout_ms < 100 || form.timeout_ms > 10_000) problems.push('The timeout must be between 100 and 10,000 milliseconds.');
  if (!Number.isInteger(form.priority)) problems.push('The priority must be a whole number.');
  return problems;
}

/** One line that says what a test came back with */
export function describeTest(result: GateTestResult): { tone: 'ok' | 'refused' | 'failed'; text: string } {
  const took = `${result.duration_ms} ms`;
  if (!result.ok) {
    return { tone: 'failed', text: result.reason === 'timeout' ? `No answer in time (${took}).` : `Not a valid answer (${took}): ${result.error ?? 'unknown'}.` };
  }
  if (result.allow) return { tone: 'ok', text: `Allowed in ${took}${result.patch ? ', with a patch' : ''}.` };
  return { tone: 'refused', text: `Refused in ${took}${result.message ? `: “${result.message}”` : ', with no message'}.` };
}

/** What the API said went wrong, as a sentence */
export async function hooksError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; error?: string; details?: { errors?: Record<string, string[]> } };
    const first = Object.entries(body.details?.errors ?? {})[0];
    if (first) return `${first[0]}: ${first[1][0]}`;
    return body.message ?? body.error ?? fallback;
  } catch {
    return fallback;
  }
}
