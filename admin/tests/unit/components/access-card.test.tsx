import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AccessCard, RestrictedBadge } from '../../../src/components/content/access-card';
import { accessTag, sameAccess } from '../../../src/lib/content-access';

const radio = (name: string) => screen.getByRole('radio', { name });
const checked = (name: string) => radio(name).getAttribute('aria-checked') === 'true';
const box = () => screen.getByLabelText('Access tags', { selector: 'input' }) as HTMLInputElement;
const type = (text: string, key?: string) => {
  fireEvent.change(box(), { target: { value: text } });
  if (key) fireEvent.keyDown(box(), { key });
};
const saveButton = () => screen.getByRole('button', { name: 'Save access' }) as HTMLButtonElement;

describe('AccessCard', () => {
  it('shows a public item as for everyone, with nothing to save', () => {
    render(<AccessCard value={{ mode: 'public', tags: [] }} onSave={vi.fn()} />);
    expect(checked('Everyone')).toBe(true);
    expect(screen.queryByLabelText('Access tags', { selector: 'input' })).toBeNull();
    expect(saveButton().disabled).toBe(true);
  });

  it('restricts an item: tags typed as people type them are saved as tags, and only on Save', async () => {
    const onSave = vi.fn(async () => {});
    render(<AccessCard value={undefined} onSave={onSave} />);
    fireEvent.click(radio('Only visitors with a tag'));
    expect(screen.getByText('With no tag, no visitor can read it.')).toBeTruthy();
    type('Gold Members!', 'Enter');
    type('staff', ',');
    expect(screen.getByText('gold-members')).toBeTruthy();
    expect(screen.getByText('staff')).toBeTruthy();
    expect(box().value).toBe('');
    expect(screen.queryByText('With no tag, no visitor can read it.')).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    // What is still in the box when Save is pressed counts
    type('beta');
    fireEvent.click(saveButton());
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ mode: 'restricted', tags: ['gold-members', 'staff', 'beta'] }));
    expect((await screen.findByRole('status')).textContent).toContain('Only visitors with one of these tags can read it now.');
  });

  it('removes a tag, opens an item again, and says what went wrong when saving fails', async () => {
    const onSave = vi.fn(async () => {
      throw new Error('You need the Editor role to change content');
    });
    render(<AccessCard value={{ mode: 'restricted', tags: ['members', 'gold'] }} onSave={onSave} />);
    expect(checked('Only visitors with a tag')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Remove gold' }));
    expect(screen.queryByText('gold')).toBeNull();
    fireEvent.click(radio('Everyone'));
    fireEvent.click(saveButton());
    // Opening keeps the tags, so restricting again later finds them
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ mode: 'public', tags: ['members'] }));
    expect((await screen.findByRole('alert')).textContent).toContain('You need the Editor role to change content');
  });

  it('takes at most twenty tags and no duplicates', async () => {
    render(<AccessCard value={{ mode: 'restricted', tags: Array.from({ length: 20 }, (_, i) => `t${i}`) }} onSave={vi.fn()} />);
    type('t3', 'Enter');
    expect(screen.getAllByText('t3')).toHaveLength(1);
    type('one-more', 'Enter');
    expect((await screen.findByRole('alert')).textContent).toContain('At most 20 tags.');
    expect(screen.queryByText('one-more')).toBeNull();
  });

  it('follows the item when it is loaded again', async () => {
    const { rerender } = render(<AccessCard value={{ mode: 'public', tags: [] }} onSave={vi.fn()} />);
    rerender(<AccessCard value={{ mode: 'restricted', tags: ['members'] }} onSave={vi.fn()} />);
    await waitFor(() => expect(checked('Only visitors with a tag')).toBe(true));
    expect(screen.getByText('members')).toBeTruthy();
  });
});

describe('RestrictedBadge', () => {
  it('marks a restricted item and says for whom; a public one has no mark', () => {
    const { container, rerender } = render(<RestrictedBadge access={{ mode: 'public', tags: [] }} />);
    expect(container.innerHTML).toBe('');
    rerender(<RestrictedBadge access={undefined} />);
    expect(container.innerHTML).toBe('');
    rerender(<RestrictedBadge access={{ mode: 'restricted', tags: ['members', 'gold'] }} />);
    expect(screen.getByText('Members only')).toBeTruthy();
    expect(container.textContent).toContain('Only visitors with: members, gold');
    rerender(<RestrictedBadge access={{ mode: 'restricted', tags: [] }} />);
    expect(container.textContent).toContain('No visitor can read it');
  });
});

describe('access tags', () => {
  it('are made from what someone types', () => {
    expect(accessTag('Gold Members!')).toBe('gold-members');
    expect(accessTag('  tier_1 ')).toBe('tier_1');
    expect(accessTag('--x--')).toBe('x');
    expect(accessTag('Ünïcödé')).toBe('n-c-d');
    expect(accessTag('***')).toBe('');
    expect(accessTag('a'.repeat(80))).toHaveLength(50);
  });

  it('compare in order', () => {
    expect(sameAccess({ mode: 'public', tags: [] }, { mode: 'public', tags: [] })).toBe(true);
    expect(sameAccess({ mode: 'public', tags: ['a'] }, { mode: 'restricted', tags: ['a'] })).toBe(false);
    expect(sameAccess({ mode: 'restricted', tags: ['a', 'b'] }, { mode: 'restricted', tags: ['a'] })).toBe(false);
  });
});
