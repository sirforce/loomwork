import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { FormReports, ReportView, rangeParams } from '@/components/forms/reports/form-reports';
import { toReport } from '@/lib/forms/api';
import { mockFetch, renderInWorkspace } from './helpers';

const apiReport = {
  totals: { submissions: 40, spam: 3, by_status: { new: 10, done: 30 }, by_disposition: { qualified: 25 } },
  views: 200,
  starts: 80,
  completion_rate: 0.5,
  daily: [
    { day: '2026-12-15', submissions: 10, views: 50, starts: 20 },
    { day: '2026-12-16', submissions: 30, views: 150, starts: 60 },
  ],
  fields: [
    { key: 'topic', label: 'Topic', type: 'single_choice', answered: 40, choices: [{ value: 'catering', label: 'Catering', count: 30 }, { value: 'other', label: 'Other', count: 10 }] },
    { key: 'nps', label: 'Recommend?', type: 'nps', answered: 20, nps: { score: 35, promoters: 10, passives: 7, detractors: 3 }, numeric: { average: 8.1, median: 9, min: 2, max: 10, distribution: [{ value: 9, count: 6 }, { value: 10, count: 4 }] } },
    { key: 'message', label: 'Message', type: 'long_text', answered: 2, recent: [{ value: 'Lovely food', at: '2026-12-16T00:00:00Z' }] },
  ],
};

describe('reports', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('normalizes the API report', () => {
    const r = toReport(apiReport);
    expect(r).toMatchObject({ submissions: 40, spam: 3, views: 200, starts: 80, completionRate: 0.5, byStatus: { new: 10, done: 30 } });
    expect(r.fields[1]!.nps!.score).toBe(35);
    expect(toReport({ totals: { submissions: 5 }, starts: 10 }).completionRate).toBe(0.5);
  });

  it('renders KPI tiles, the funnel and field charts with text equivalents', () => {
    render(<ReportView report={toReport(apiReport)} />);
    const tiles = screen.getAllByRole('definition').map((d) => d.textContent);
    expect(tiles).toEqual(expect.arrayContaining(['40', '200', '80', '50%', '+35']));
    // Funnel table for screen readers
    const funnel = screen.getByRole('table', { name: 'Completion funnel' });
    expect(within(funnel).getByText('Starts').closest('tr')!.textContent).toContain('80');
    // Daily chart has a table too
    expect(screen.getByRole('table', { name: 'Submissions per day' })).toBeTruthy();
    expect(within(screen.getByRole('table', { name: 'Answers to Topic' })).getByText('Catering')).toBeTruthy();
    expect(screen.getByText('Lovely food')).toBeTruthy();
    expect(screen.getByRole('figure', { name: 'Net Promoter Score 35' })).toBeTruthy();
  });

  it('shows an empty state with no data', () => {
    render(<ReportView report={toReport({ totals: { submissions: 0 }, views: 0, starts: 0, daily: [], fields: [] })} />);
    expect(screen.getByText('No data in this period')).toBeTruthy();
  });

  it('requests the selected date range', async () => {
    const fetch = mockFetch({ 'GET /api/forms/f1/report': { data: apiReport } });
    renderInWorkspace(<FormReports />);
    await screen.findByText('Completion funnel', { selector: 'h3' });
    const url = new URL(String(fetch.mock.calls[0]![0]), 'http://x');
    expect(url.searchParams.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(rangeParams('all')).toEqual({});
    expect(rangeParams('7', new Date('2026-12-17T12:00:00Z'))).toEqual({ from: '2026-12-11', to: '2026-12-17' });
  });
});
