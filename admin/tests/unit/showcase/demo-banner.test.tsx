import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DemoBanner } from '../../../src/components/layout/demo-banner';

describe('DemoBanner (spec 058)', () => {
  it('tells the visitor the demo is read-only and masked', () => {
    render(<DemoBanner visible />);
    expect(screen.getByRole("status").textContent).toBe("You're signed in to the read-only demo. Personal data is masked.");
  });

  it('shows nothing to everyone else', () => {
    const { container } = render(<DemoBanner visible={false} />);
    expect(container.innerHTML).toBe("");
  });
});
