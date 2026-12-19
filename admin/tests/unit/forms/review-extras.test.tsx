/** The review step's extra settings in the pipeline designer (spec 068) */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { ReviewExtras } from '@/components/forms/pipeline/review-extras';
import type { PipelineStep } from '@/lib/forms/types';

vi.mock('@/lib/proxy-fetch', () => ({ getDisplayedEnvironment: () => 'env_a_dev' }));

const others: PipelineStep[] = [{ id: 'board', type: 'end', config: {} } as PipelineStep];
let latest: Record<string, unknown>;

function Harness({ config }: { config: Record<string, unknown> }) {
  const [step, setStep] = useState<PipelineStep>({ id: 'legal', type: 'review', config } as PipelineStep);
  return (
    <ReviewExtras
      idPrefix="t"
      step={step}
      others={others}
      onChange={(next) => {
        latest = next;
        setStep({ ...step, config: next });
      }}
    />
  );
}

const outcomes = () => latest.outcomes as Array<{ id: string; label: string }>;

describe('outcomes of a review step', () => {
  beforeEach(() => {
    latest = {};
  });

  it('a saved outcome keeps its id when its label changes: branches, variables and emailed links refer to it', () => {
    render(<Harness config={{ outcomes: [{ id: 'escalate', label: 'Escalate', goto: 'board', comment: 'required' }] }} />);
    fireEvent.change(screen.getByLabelText('Outcome 1 label'), { target: { value: 'Send to the board' } });
    expect(outcomes()).toEqual([{ id: 'escalate', label: 'Send to the board', goto: 'board', comment: 'required' }]);
  });

  it('a new outcome takes its id from its label until it is saved', () => {
    render(<Harness config={{ outcomes: [{ id: 'escalate', label: 'Escalate', goto: 'board' }] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add an outcome' }));
    expect(outcomes()).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Outcome 2 label'), { target: { value: 'Ask legal' } });
    expect(outcomes()[1]).toMatchObject({ id: 'ask_legal', label: 'Ask legal' });
    fireEvent.change(screen.getByLabelText('Outcome 2 label'), { target: { value: 'Ask the lawyers' } });
    expect(outcomes()[1]).toMatchObject({ id: 'ask_the_lawyers', label: 'Ask the lawyers' });
    // The saved one is untouched throughout
    expect(outcomes()[0]).toMatchObject({ id: 'escalate', label: 'Escalate' });
  });
});
