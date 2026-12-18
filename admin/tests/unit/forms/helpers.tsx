import { vi } from 'vitest';
import { render } from '@testing-library/react';
import type { FormDefinition } from '@loomwork-cms/forms';
import { FormWorkspaceContext } from '@/components/forms/form-workspace';
import type { Form } from '@/lib/forms/types';

export const contactDef: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    {
      key: 'topic',
      type: 'single_choice',
      label: 'What is it about?',
      required: true,
      options: [
        { value: 'catering', label: 'Catering', score: 10 },
        { value: 'other', label: 'Something else' },
      ],
    },
    { key: 'guests', type: 'number', label: 'How many guests?', show_if: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { key: 'total', type: 'calculation', label: 'Estimate', formula: '{guests} * 45', decimals: 0 },
  ],
  steps: [
    { id: 'who', title: 'About you', fields: ['name', 'email'] },
    { id: 'what', title: 'Your request', fields: ['topic', 'guests', 'total'] },
  ],
  endings: [
    { id: 'end-catering', title: 'Thanks {name}!', message: 'Our events team replies within a day.', when: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { id: 'end-general', title: 'Thanks!', message: "We'll be in touch." },
  ],
};

export function makeForm(over: Partial<Form> = {}): Form {
  return {
    id: 'f1',
    key: 'contact',
    name: 'Contact',
    description: null,
    status: 'published',
    responseCount: 3,
    lastResponseAt: null,
    publishedVersion: 2,
    updatedAt: null,
    createdAt: null,
    definition: contactDef,
    settings: {},
    ...over,
  };
}

export function renderInWorkspace(ui: React.ReactElement, form: Form = makeForm(), extra: Partial<React.ContextType<typeof FormWorkspaceContext> & object> = {}) {
  const value = {
    form,
    setForm: vi.fn(),
    reload: vi.fn(async () => undefined),
    saveSettings: vi.fn(async (patch) => ({ ...form, settings: { ...form.settings, ...patch } })),
    setDirtyCheck: vi.fn(),
    confirmLeave: () => true,
    ...extra,
  };
  return { ...render(<FormWorkspaceContext.Provider value={value}>{ui}</FormWorkspaceContext.Provider>), workspace: value };
}

type Handler = (url: URL, init: RequestInit) => unknown;

/** Stub fetch with "METHOD /path" handlers; returns the mock so tests can inspect calls. */
export function mockFetch(routes: Record<string, Handler | unknown>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://localhost');
    const key = `${(init.method ?? 'GET').toUpperCase()} ${url.pathname}`;
    const route = routes[key];
    if (route === undefined) return new Response(JSON.stringify({ error: `no route ${key}` }), { status: 404 });
    const body = typeof route === 'function' ? (route as Handler)(url, init) : route;
    if (body instanceof Response) return body;
    return new Response(body === null ? null : JSON.stringify(body), { status: body === null ? 204 : 200, headers: { 'Content-Type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

export const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body));
