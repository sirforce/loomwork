import { describe, it, expect } from 'vitest';
import { EMPTY_GATE, describeTest, gateEventGroups, gateFormProblems, hasFormsEvent, hooksError, type HookEventInfo } from '@/lib/hooks-settings';

const EVENTS: HookEventInfo[] = [
  { name: 'content:page:before_create', kinds: ['transform', 'gate'], gate: true },
  { name: 'content:page:after_create', kinds: ['announce'], gate: false },
  { name: 'content:page:before_publish', kinds: ['gate'], gate: true },
  { name: 'content:post:before_delete', kinds: ['gate'], gate: true },
  { name: 'forms:submission:before_create', kinds: ['transform', 'gate'], gate: true },
  { name: 'forms:review:before_decide', kinds: ['transform', 'gate'], gate: true },
  { name: 'forms:step:before_run', kinds: ['gate'], gate: false },
];

describe('Settings → Hooks: the page\'s rules', () => {
  it('groups the events a gate can be set on, in words', () => {
    expect(gateEventGroups(EVENTS)).toEqual([
      { label: 'Pages', events: [{ name: 'content:page:before_create', label: 'Before it is created' }, { name: 'content:page:before_publish', label: 'Before it is published' }] },
      { label: 'Blog posts', events: [{ name: 'content:post:before_delete', label: 'Before it is deleted' }] },
      { label: 'Form responses', events: [{ name: 'forms:submission:before_create', label: 'Before it is stored' }] },
      { label: 'Form reviews', events: [{ name: 'forms:review:before_decide', label: 'Before a decision is applied' }] },
    ]);
    expect(gateEventGroups([])).toEqual([]);
  });

  it('knows when answers could be sent', () => {
    expect(hasFormsEvent(['content:page:before_publish'])).toBe(false);
    expect(hasFormsEvent(['content:page:before_publish', 'forms:submission:before_create'])).toBe(true);
  });

  it('says what to fix before a gate is saved', () => {
    expect(gateFormProblems(EMPTY_GATE)).toEqual(['Give the gate a name.', 'The address must start with https://']);
    const ok = { ...EMPTY_GATE, name: 'Legal', url: 'https://gate.example/check' };
    expect(gateFormProblems(ok)).toEqual([]);
    expect(gateFormProblems({ ...ok, url: 'gate.example' })).toEqual(['The address must start with https://']);
    expect(gateFormProblems({ ...ok, url: 'https://gate.example/a b' })).toEqual(['The address must start with https://']);
    for (const timeout_ms of [0, 99, 10_001, 1.5]) expect(gateFormProblems({ ...ok, timeout_ms })).toEqual(['The timeout must be between 100 and 10,000 milliseconds.']);
    expect(gateFormProblems({ ...ok, priority: 1.5 })).toEqual(['The priority must be a whole number.']);
  });

  it('describes what a test came back with', () => {
    const base = { event: 'content:page:before_publish', sample: true, duration_ms: 42 };
    expect(describeTest({ ...base, ok: true, allow: true })).toEqual({ tone: 'ok', text: 'Allowed in 42 ms.' });
    expect(describeTest({ ...base, ok: true, allow: true, patch: { fields: {} } })).toEqual({ tone: 'ok', text: 'Allowed in 42 ms, with a patch.' });
    expect(describeTest({ ...base, ok: true, allow: false, message: 'Not yet' })).toEqual({ tone: 'refused', text: 'Refused in 42 ms: “Not yet”.' });
    expect(describeTest({ ...base, ok: true, allow: false })).toEqual({ tone: 'refused', text: 'Refused in 42 ms, with no message.' });
    expect(describeTest({ ...base, ok: false, reason: 'timeout' })).toEqual({ tone: 'failed', text: 'No answer in time (42 ms).' });
    expect(describeTest({ ...base, ok: false, reason: 'error', error: 'It answered 503' })).toEqual({ tone: 'failed', text: 'Not a valid answer (42 ms): It answered 503.' });
  });

  it('turns an API error into a sentence', async () => {
    const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 422 });
    expect(await hooksError(reply({ details: { errors: { url: ['This address is not allowed here'] } } }), 'x')).toBe('url: This address is not allowed here');
    expect(await hooksError(reply({ message: 'Hook gate with name "G" already exists' }), 'x')).toBe('Hook gate with name "G" already exists');
    expect(await hooksError(reply({ error: 'Forbidden' }), 'x')).toBe('Forbidden');
    expect(await hooksError(new Response('<html>', { status: 502 }), 'The gate could not be saved.')).toBe('The gate could not be saved.');
  });
});
