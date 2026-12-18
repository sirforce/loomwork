import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DamageNotice, VerificationLine, damageSummary } from '@/components/transfer/verification';
import type { VerifyReport } from '@/lib/transfer-client';

const report = (over: Partial<VerifyReport> = {}): VerifyReport => ({
  ok: true, verifiable: true, version: 2, manifest_ok: true,
  sections: [{ name: 'pages', items: 16, status: 'ok' }, { name: 'posts', items: 12, status: 'ok' }],
  media: { files: 74, checked: 74, damaged: [] }, damaged: [], ...over,
});

describe('checksum results (spec 064)', () => {
  afterEach(cleanup);

  it('says a package is verified, with what was checked', () => {
    render(<VerificationLine report={report()} />);
    expect(screen.getByTestId('verification').textContent).toBe('Verified: 2 sections and 74 media files match their checksums.');
  });

  it('says an older or hand-made package cannot be verified, without calling it damaged', () => {
    render(<VerificationLine report={report({ verifiable: false, version: 1, sections: [], media: { files: 0, checked: 0, damaged: [] } })} />);
    expect(screen.getByTestId('verification').textContent).toMatch(/no checksums .* cannot be verified/);
    expect(screen.queryByText(/Damaged/)).toBeNull();
  });

  it('names the damaged parts in words', () => {
    const damaged = report({ ok: false, damaged: ['posts', 'collection_items'], media: { files: 74, checked: 74, damaged: ['hero.jpg'] } });
    expect(damageSummary(damaged)).toEqual(['blog posts', 'collection items', 'media file hero.jpg']);
    expect(damageSummary(report({ ok: false, manifest_ok: false }))[0]).toMatch(/manifest/);
  });

  it('a damaged package says nothing was changed and asks before leaving the damaged parts out', () => {
    const onSkip = vi.fn();
    render(<DamageNotice report={report({ ok: false, damaged: ['posts'] })} skip={false} onSkipChange={onSkip} action="import" />);
    const notice = screen.getByTestId('damage-notice');
    expect(notice.textContent).toContain('Nothing has been changed');
    expect(notice.textContent).toContain('blog posts');
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onSkip).toHaveBeenCalledWith(true);
    expect(notice.textContent).toMatch(/Leave out the damaged parts and import the rest/);
  });

  it('offers no way round a package without a usable manifest', () => {
    render(<DamageNotice report={report({ ok: false, verifiable: false, manifest_ok: false, damaged: ['manifest'] })} skip={false} onSkipChange={() => {}} action="restore" />);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByTestId('damage-notice').textContent).toMatch(/cannot be restored/);
  });
});
