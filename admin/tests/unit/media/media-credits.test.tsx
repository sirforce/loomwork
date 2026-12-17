/**
 * Spec 063: credit and licence fields in the media library (who may edit, what is sent, validation).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MediaCreditsForm } from '../../../src/components/media/media-credits-form';
import { creditsPatch, mediaCreditsAccess, MEDIA_CREDITS_ROLE_READ_ONLY } from '../../../src/lib/media/credits';
import { cmsRequiredRole } from '../../../src/lib/cms-proxy-rules';

const asset = {
  id: 'm1',
  credit: 'Photo: Ada Example (CC0 1.0), via Flickr',
  creator: 'Ada Example',
  creator_url: 'https://photos.example/ada',
  license: 'CC0 1.0',
  license_url: 'https://creativecommons.org/publicdomain/zero/1.0/',
  acquire_license_page: null,
};

describe('media credits access', () => {
  it('editors and above edit; viewers and the demo visitor read', () => {
    expect(mediaCreditsAccess({ role: 'EDITOR' }).canEdit).toBe(true);
    expect(mediaCreditsAccess({ role: 'OWNER' }).canEdit).toBe(true);
    expect(mediaCreditsAccess({ role: null, isSuperAdmin: true }).canEdit).toBe(true);
    expect(mediaCreditsAccess({ role: 'VIEWER' })).toEqual({ canEdit: false, reason: MEDIA_CREDITS_ROLE_READ_ONLY });
    expect(mediaCreditsAccess({ role: 'OWNER', isDemoVisitor: true }).canEdit).toBe(false);
  });

  it('the CMS proxy needs Editor to PATCH a media item', () => {
    expect(cmsRequiredRole('PATCH', ['media', 'm1'])).toBe('EDITOR');
    expect(cmsRequiredRole('GET', ['media', 'm1'])).toBe('VIEWER');
  });
});

describe('creditsPatch', () => {
  it('sends only changed fields; cleared fields become null', () => {
    expect(creditsPatch(asset, { ...asset, creator: 'Ada E.', license_url: '' })).toEqual({ ok: true, patch: { creator: 'Ada E.', license_url: null } });
    expect(creditsPatch(asset, { ...asset })).toEqual({ ok: true, patch: {} });
  });

  it('rejects links that are not http(s) and over-long text', () => {
    const bad = creditsPatch(asset, { ...asset, acquire_license_page: 'javascript:alert(1)' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.acquire_license_page).toMatch(/http/);
    const long = creditsPatch(asset, { ...asset, credit: 'x'.repeat(501) });
    expect(long.ok).toBe(false);
  });
});

describe('MediaCreditsForm', () => {
  it('shows the fields read-only for viewers, with the reason', () => {
    render(<MediaCreditsForm asset={asset} canEdit={false} readOnlyReason={MEDIA_CREDITS_ROLE_READ_ONLY} onSave={vi.fn()} />);
    const credit = screen.getByLabelText('Credit line') as HTMLInputElement;
    expect(credit.value).toBe(asset.credit);
    expect(credit.readOnly).toBe(true);
    expect(screen.getByText(MEDIA_CREDITS_ROLE_READ_ONLY)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /save credit/i })).toBeNull();
  });

  it('uses URL inputs for links and saves only what changed', async () => {
    const onSave = vi.fn(async () => {});
    render(<MediaCreditsForm asset={asset} canEdit readOnlyReason={null} onSave={onSave} />);
    expect((screen.getByLabelText('Creator URL') as HTMLInputElement).type).toBe('url');
    fireEvent.change(screen.getByLabelText('Creator'), { target: { value: 'Ada E.' } });
    fireEvent.click(screen.getByRole('button', { name: /save credit/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ creator: 'Ada E.' }));
  });

  it('shows a validation error and does not save', async () => {
    const onSave = vi.fn(async () => {});
    render(<MediaCreditsForm asset={asset} canEdit readOnlyReason={null} onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Licence URL'), { target: { value: 'ftp://x.example' } });
    fireEvent.click(screen.getByRole('button', { name: /save credit/i }));
    expect(await screen.findByText(/must be an http/i)).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });
});
