import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RestoreConfirmation, deletedTotal, namesMatch } from '@/components/transfer/restore-confirmation';
import { ImportReportView } from '@/components/transfer/import-report';
import type { ImportReport } from '@/lib/transfer-client';

const counts = (over: Record<string, number> = {}) => ({ pages: 0, posts: 0, ...over });
const report = (over: Partial<ImportReport> = {}): ImportReport => ({
  dry_run: true, mode: 'replace', created: counts(), updated: counts(), skipped: counts(), deleted: counts(), warnings: [], ...over,
});

describe('confirming a Replace restore (spec 064 §7.1)', () => {
  afterEach(cleanup);

  it('is ready only when the environment name is typed exactly', () => {
    const onReady = vi.fn();
    render(<RestoreConfirmation envName="Development" tenantName="Ember & Oak" production={false} deleted={3} onReadyChange={onReady} />);
    expect(screen.getByTestId('restore-confirmation').textContent).toContain('deletes 3 items');
    expect(screen.getByTestId('restore-confirmation').textContent).toContain('kept for seven days');
    expect(onReady).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText(/environment's name/), { target: { value: 'development' } });
    expect(onReady).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText(/environment's name/), { target: { value: ' Development ' } });
    expect(onReady).toHaveBeenLastCalledWith(true);
    expect(screen.queryByLabelText(/tenant's name/)).toBeNull();
  });

  it('asks for the tenant name too before replacing Production', () => {
    const onReady = vi.fn();
    render(<RestoreConfirmation envName="Production" tenantName="Ember & Oak" production deleted={0} onReadyChange={onReady} />);
    fireEvent.change(screen.getByLabelText(/environment's name/), { target: { value: 'Production' } });
    expect(onReady).toHaveBeenLastCalledWith(false);
    fireEvent.change(screen.getByLabelText(/tenant's name/), { target: { value: 'Ember & Oak' } });
    expect(onReady).toHaveBeenLastCalledWith(true);
  });

  it('never matches an empty name, and adds up what a preview deletes', () => {
    expect(namesMatch('', '')).toBe(false);
    expect(deletedTotal(report({ deleted: counts({ pages: 2, posts: 5 }) }))).toBe(7);
    expect(deletedTotal(null)).toBe(0);
  });
});

describe('what a restore reports (spec 064)', () => {
  afterEach(cleanup);

  it('says what happened to each section, what is left to do, and how to reverse it', () => {
    render(
      <ImportReportView
        report={report({
          dry_run: false,
          relation: 'other',
          sections: [
            { name: 'history', outcome: 'skipped', detail: 'Version history stays with the environment it was made in.' },
            { name: 'integrations', outcome: 'restored', detail: '2 webhooks added (switched off).' },
          ],
          to_finish: ['2 webhooks are switched off: their addresses belong to the environment the package came from.'],
          safety_backup: { id: 's1', label: 'Before restore of Monday', expires_at: '2026-12-25T10:00:00.000Z' },
        })}
      />
    );
    expect(screen.getByTestId('relation').textContent).toMatch(/another environment/);
    const sections = screen.getByTestId('sections').textContent!;
    expect(sections).toContain('Version history: not restored.');
    expect(sections).toContain('Webhooks and payment providers: 2 webhooks added (switched off).');
    expect(screen.getByTestId('to-finish').textContent).toContain('To finish by hand');
    expect(screen.getByTestId('safety-backup').textContent).toContain('Before restore of Monday');
  });

  it('a plain content import shows none of that', () => {
    render(<ImportReportView report={report({ mode: 'merge', relation: 'other', sections: [], to_finish: [] })} />);
    for (const id of ['relation', 'sections', 'to-finish', 'safety-backup']) expect(screen.queryByTestId(id)).toBeNull();
  });
});
