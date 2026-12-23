/** Spec 082: a response's file in the Admin UI (a download through the API, never the storage address), and what is in force. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import type { Field } from '@loomwork-cms/forms';

const uploadPolicy = vi.fn();
vi.mock('@/lib/db', () => ({ prisma: { user: { findUnique: vi.fn(async () => null) } } }));
vi.mock('@/lib/forms/api', async (orig) => {
  const actual = await orig<typeof import('@/lib/forms/api')>();
  return { ...actual, formsApi: { ...actual.formsApi, uploadPolicy: (...a: unknown[]) => uploadPolicy(...a) } };
});

import { AnswerValue } from '@/components/forms/inbox/submission-detail';
import { UploadPolicy } from '@/components/forms/settings/upload-policy';
import { formsApi } from '@/lib/forms/api';
import { visitorBlockReason } from '@/lib/demo-visitor';

const field = { key: 'cv', type: 'file', label: 'CV' } as Field;
const STORAGE = 'https://media.example/o1/form-uploads/f1/0f8fad5b-d9cb-469f-a165-70867728950e/cv.pdf';
const file = { id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: 'cv.pdf', type: 'application/pdf', size: 20480, url: STORAGE };
const where = { formId: 'f1', submissionId: 's1' };

describe('a file answer in a response', () => {
  it('is downloaded through the API, and the storage address is nowhere on the page', () => {
    const { container } = render(<AnswerValue field={field} value={file} download={where} />);
    const link = screen.getByRole('link', { name: /Download cv\.pdf/ });
    expect(link.getAttribute('href')).toBe('/api/forms/f1/submissions/s1/files/cv/');
    expect(link.hasAttribute('download')).toBe(true);
    expect(link.getAttribute('target')).toBeNull();
    expect(link.className).toContain('min-h-11');
    expect(screen.getByText(/20 KB/)).toBeTruthy();
    expect(container.innerHTML).not.toContain('media.example');
    expect(formsApi.fileUrl('f 1', 's/1', 'cv')).toBe('/api/forms/f%201/submissions/s%2F1/files/cv/');
  });

  it('is named and not linked where there is nothing to download from (the print view)', () => {
    const { container } = render(<AnswerValue field={field} value={file} />);
    expect(screen.getByText('cv.pdf')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.innerHTML).not.toContain('media.example');
  });

  it('says when the file expired or is missing, with no link', () => {
    const first = render(<AnswerValue field={field} value={{ id: file.id, name: 'cv.pdf', type: 'application/pdf', size: 9, expired: true }} download={where} />);
    expect(screen.getByText('cv.pdf')).toBeTruthy();
    expect(screen.getByText('Expired')).toBeTruthy();
    expect(screen.getByText(/removed when it expired/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    first.unmount();
    render(<AnswerValue field={field} value={{ id: file.id, name: 'cv.pdf', type: 'application/pdf', size: 9, missing: true }} download={where} />);
    expect(screen.getByText('Missing')).toBeTruthy();
    expect(screen.getByText(/no longer in storage/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('never makes a link of an address that an answer holds, whatever it is', () => {
    for (const value of [STORAGE, { url: 'javascript:alert(1)', name: 'x.pdf' }, { url: STORAGE }, [file], { id: 'not-an-id', name: 'cv.pdf', url: STORAGE }]) {
      const { container, unmount } = render(<AnswerValue field={field} value={value} download={where} />);
      expect(container.querySelector('a[href^="http"], a[href^="javascript"]'), JSON.stringify(value)).toBeNull();
      expect(container.innerHTML, JSON.stringify(value)).not.toContain('media.example');
      unmount();
    }
  });

  it('a field key that is not one is not put in an address', () => {
    render(<AnswerValue field={{ ...field, key: '../../x' } as Field} value={file} download={where} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('what happens to uploaded files here', () => {
  beforeEach(() => {
    uploadPolicy.mockReset();
  });

  it('says the grace time, the expiry and the retention that are in force, read-only', async () => {
    uploadPolicy.mockResolvedValue({ graceHours: 48, formUploadsDays: 90, formSubmissionsDays: 365, sweepSchedule: '40 4 * * *' });
    const { container } = render(<UploadPolicy />);
    await waitFor(() => expect(screen.getByText(/48 hours/)).toBeTruthy());
    expect(screen.getByText(/90 days/)).toBeTruthy();
    expect(screen.getByText(/365 days/)).toBeTruthy();
    expect(screen.getByText(/set by the installation/i)).toBeTruthy();
    expect(container.querySelector('input, select, textarea, button')).toBeNull();
  });

  it('says when nothing expires', async () => {
    uploadPolicy.mockResolvedValue({ graceHours: 24, formUploadsDays: null, formSubmissionsDays: null, sweepSchedule: '40 4 * * *' });
    render(<UploadPolicy />);
    await waitFor(() => expect(screen.getByText(/24 hours/)).toBeTruthy());
    expect(screen.getByText(/Files of responses are kept as long as their response/)).toBeTruthy();
    expect(screen.getByText(/Responses are kept until someone deletes them/)).toBeTruthy();
  });

  it('says so when it cannot be read', async () => {
    uploadPolicy.mockRejectedValue(new Error('down'));
    render(<UploadPolicy />);
    await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
  });
});

describe('the read-only demo visitor', () => {
  it('cannot download a respondent\'s file, and can still read responses', () => {
    expect(visitorBlockReason('forms', 'GET', ['f1', 'submissions', 's1', 'files', 'cv'])).toMatch(/not available in the read-only demo/);
    expect(visitorBlockReason('forms', 'GET', ['f1', 'submissions'])).toBeNull();
    expect(visitorBlockReason('forms', 'GET', ['submissions', 's1'])).toBeNull();
    expect(visitorBlockReason('forms', 'GET', ['uploads', 'policy'])).toBeNull();
    expect(visitorBlockReason('forms', 'POST', ['uploads', 'reconcile'])).toMatch(/read-only/);
  });
});
