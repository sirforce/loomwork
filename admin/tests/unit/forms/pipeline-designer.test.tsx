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
