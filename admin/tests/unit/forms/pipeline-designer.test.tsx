import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { PipelineDesigner } from '@/components/forms/pipeline/pipeline-designer';
import { makeForm, mockFetch, renderInWorkspace } from './helpers';

const pipeline = {
  steps: [
    { id: 'route', name: 'Route by topic', type: 'branch' as const, config: { paths: [{ name: 'Catering', when: { all: [{ field: 'topic', op: 'eq' as const, value: 'catering' }] }, goto: 'events' }], otherwise: 'done' } },
    { id: 'events', name: 'Tell events', type: 'notify' as const, config: { to: ['events@example.com'], subject: 'New catering lead from {name}' } },
    { id: 'done', type: 'end' as const, config: {} },
  ],
};

describe('PipelineDesigner', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('draws steps with branch lanes', () => {
    mockFetch({});
    renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline } }));
    const lanes = screen.getByLabelText('Exits of Route by topic');
    expect(within(lanes).getByText('Catering')).toBeTruthy();
    expect(within(lanes).getByRole('button', { name: '→ Tell events' })).toBeTruthy();
    expect(within(lanes).getByText('Otherwise')).toBeTruthy();
  });

  it('adds a step from the palette, shows its problems on the canvas, and blocks saving', async () => {
    mockFetch({});
    const { workspace } = renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline } }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a step after Tell events' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /webhook/i }));
    expect(screen.getAllByText(/Enter an http\(s\) URL/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /save pipeline/i }));
    expect(workspace.saveSettings).not.toHaveBeenCalled();

    // Fix it in the side panel, then save
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'https://hooks.example.com/x' } });
    fireEvent.click(screen.getByRole('button', { name: /save pipeline/i }));
    await waitFor(() => expect(workspace.saveSettings).toHaveBeenCalled());
    const saved = (workspace.saveSettings as ReturnType<typeof vi.fn>).mock.calls[0]![0].pipeline;
    expect(saved.steps.map((s: { type: string }) => s.type)).toEqual(['branch', 'notify', 'webhook', 'end']);
  });

  it('reorders with the move buttons', () => {
    mockFetch({});
    renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline } }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Tell events up' }));
    const names = screen.getAllByRole('button', { pressed: false }).map((b) => b.textContent).filter((t) => /Tell events|Route by topic/.test(t ?? ''));
    expect(names[0]).toContain('Tell events');
  });

  it('does a dry run and highlights the path', () => {
    mockFetch({});
    renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline } }));
    fireEvent.click(screen.getByRole('button', { name: /test run/i }));
    const panel = screen.getByRole('complementary', { name: 'Test run' });
    fireEvent.change(within(panel).getByLabelText(/your name/i), { target: { value: 'Ada' } });
    fireEvent.click(within(panel).getByLabelText('Catering'));
    fireEvent.click(within(panel).getByRole('button', { name: /^run$/i }));
    const path = within(panel).getByRole('list');
    expect(within(path).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Took "Catering"'),
      expect.stringContaining('Would email events@example.com: "New catering lead from Ada"'),
      expect.stringContaining('Pipeline ends'),
    ]);
  });
});

describe('PipelineDesigner: variables and step outputs (spec 066)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const withHook = {
    steps: [
      { id: 'crm', name: 'Send to CRM', type: 'webhook' as const, config: { url: 'https://crm.example.com/leads', capture: { lead_id: 'data.id' } } },
      { id: 'tell', name: 'Tell sales', type: 'notify' as const, config: { to: ['sales@example.com'], subject: 'New lead' } },
    ],
  };
  /** Open a step's side panel: its node on the canvas is the toggle button that carries its name */
  const open = (name: string) => fireEvent.click(screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed') && (b.textContent ?? '').includes(name))[0]!);
  const saved = (workspace: { saveSettings: unknown }) => (workspace.saveSettings as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0].pipeline.steps as Array<{ id: string; config: Record<string, unknown> }>;

  it('edits a webhook step: headers, a JSON body and captures, and saves only what is valid', async () => {
    mockFetch({});
    const { workspace } = renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline: withHook } }));
    open('Send to CRM');

    fireEvent.click(screen.getByRole('button', { name: 'Add header' }));
    fireEvent.change(screen.getByLabelText('Header name 1'), { target: { value: 'Authorization' } });
    fireEvent.change(screen.getByLabelText('Header value 1'), { target: { value: 'Bearer abc' } });
    // A credential is typed like a password
    expect((screen.getByLabelText('Header value 1') as HTMLInputElement).type).toBe('password');

    const body = screen.getByLabelText('Body (JSON)');
    fireEvent.change(body, { target: { value: '{ "name": {name} }' } });
    expect(screen.getByText(/not valid JSON\. Put variables inside quotes/)).toBeTruthy();
    fireEvent.change(body, { target: { value: '{ "name": "{name}", "ref": "{submission.id}" }' } });
    expect(screen.queryByText(/not valid JSON/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add capture' }));
    fireEvent.change(screen.getByLabelText('Capture name 2'), { target: { value: 'owner' } });
    fireEvent.change(screen.getByLabelText('Capture path 2'), { target: { value: 'data.owner.email' } });

    fireEvent.click(screen.getByRole('button', { name: /save pipeline/i }));
    await waitFor(() => expect(workspace.saveSettings).toHaveBeenCalled());
    expect(saved(workspace)[0]!.config).toMatchObject({
      url: 'https://crm.example.com/leads',
      headers: { Authorization: 'Bearer abc' },
      body: { name: '{name}', ref: '{submission.id}' },
      capture: { lead_id: 'data.id', owner: 'data.owner.email' },
    });
  });

  it('shows a mistake on the canvas and blocks saving: a variable in the host, a reserved header, a path that is not a path', () => {
    mockFetch({});
    const { workspace } = renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline: withHook } }));
    open('Send to CRM');
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'https://{name}.example.com/leads' } });
    expect(screen.getAllByText(/only after the host/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('URL'), { target: { value: 'https://crm.example.com/leads/{name}' } });
    expect(screen.queryByText(/URL: .*only after the host/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Add header' }));
    fireEvent.change(screen.getByLabelText('Header name 1'), { target: { value: 'X-Loomwork-Signature' } });
    expect(screen.getAllByText(/X-Loomwork-Signature is set by Loomwork/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Capture path 1'), { target: { value: 'data.__proto__.x' } });
    expect(screen.getAllByText(/is not a path/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /save pipeline/i }));
    expect(workspace.saveSettings).not.toHaveBeenCalled();
  });

  it('offers a step only what can exist when it runs', async () => {
    mockFetch({});
    renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline: withHook } }));
    // The later step may use what the webhook captured
    open('Tell sales');
    fireEvent.click(screen.getByRole('button', { name: 'Insert merge tag into Subject' }));
    const later = await screen.findByRole('listbox', { name: 'Merge tags' });
    expect(within(later).getByText('{steps.crm.output.lead_id}')).toBeTruthy();
    expect(within(later).getByText('{submission.id}')).toBeTruthy();
    fireEvent.click(within(later).getByText('{steps.crm.output.lead_id}'));
    expect((screen.getByLabelText('Subject') as HTMLInputElement).value).toBe('New lead{steps.crm.output.lead_id}');
    // One tap adds an address an earlier step produced to the recipients
    expect(screen.getByRole('button', { name: '+ {steps.crm.output.lead_id}' })).toBeTruthy();

    // The webhook itself runs first: it is not offered its own output
    open('Send to CRM');
    fireEvent.click(screen.getByRole('button', { name: 'Insert merge tag into URL' }));
    const first = await screen.findByRole('listbox', { name: 'Merge tags' });
    expect(within(first).queryByText('{steps.crm.output.lead_id}')).toBeNull();
    expect(within(first).getByText('{submission.id}')).toBeTruthy();
  });

  it('keeps a credential the person cannot see: shown as set, sent back untouched', async () => {
    mockFetch({});
    const hidden = { steps: [{ ...withHook.steps[0]!, config: { ...withHook.steps[0]!.config, secret: '[redacted]', headers: { Authorization: '[redacted]', 'X-Team': 'sales' } } }, withHook.steps[1]!] };
    const { workspace } = renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline: hidden } }));
    open('Send to CRM');
    const value = screen.getByLabelText('Header value 1') as HTMLInputElement;
    expect(value.value).toBe('');
    expect(value.placeholder).toMatch(/Hidden from you; saving keeps it/);
    fireEvent.change(screen.getByLabelText('Header value 2'), { target: { value: 'support' } });
    fireEvent.click(screen.getByRole('button', { name: /save pipeline/i }));
    await waitFor(() => expect(workspace.saveSettings).toHaveBeenCalled());
    expect(saved(workspace)[0]!.config.headers).toEqual({ Authorization: '[redacted]', 'X-Team': 'support' });
  });

  it('shows in a test run what each step would send, with sample captured values', () => {
    mockFetch({});
    const pipelineWithVars = { steps: [withHook.steps[0]!, { ...withHook.steps[1]!, config: { to: ['sales@example.com', '{name}'], subject: 'Lead {steps.crm.output.lead_id} from {name}' } }] };
    renderInWorkspace(<PipelineDesigner />, makeForm({ settings: { pipeline: pipelineWithVars } }));
    fireEvent.click(screen.getByRole('button', { name: /test run/i }));
    const panel = screen.getByRole('complementary', { name: 'Test run' });
    fireEvent.change(within(panel).getByLabelText(/your name/i), { target: { value: 'Ada' } });
    fireEvent.change(within(panel).getByLabelText('crm.lead_id'), { target: { value: 'L-77' } });
    fireEvent.click(within(panel).getByRole('button', { name: /^run$/i }));
    const text = within(panel).getByRole('list').textContent ?? '';
    expect(text).toContain('Would email sales@example.com: "Lead L-77 from Ada"');
    expect(text).toContain('Dropped (not an address)');
    expect(text).toContain('lead_id = L-77');
  });
});
