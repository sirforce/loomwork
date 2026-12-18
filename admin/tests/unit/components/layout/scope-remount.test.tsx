import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { useEffect } from 'react';
import { ScopeRemount } from '@/components/layout/scope-remount';

function Loader({ onLoad }: { onLoad: () => void }) {
  useEffect(() => {
    onLoad();
  }, [onLoad]);
  return <p>content</p>;
}

describe('ScopeRemount', () => {
  it('reloads the page content when the environment changes', () => {
    const onLoad = vi.fn();
    const { rerender } = render(
      <ScopeRemount tenantId="t1" environmentId="dev">
        <Loader onLoad={onLoad} />
      </ScopeRemount>,
    );
    expect(onLoad).toHaveBeenCalledTimes(1);

    rerender(
      <ScopeRemount tenantId="t1" environmentId="dev">
        <Loader onLoad={onLoad} />
      </ScopeRemount>,
    );
    expect(onLoad).toHaveBeenCalledTimes(1);

    rerender(
      <ScopeRemount tenantId="t1" environmentId="prod">
        <Loader onLoad={onLoad} />
      </ScopeRemount>,
    );
    expect(onLoad).toHaveBeenCalledTimes(2);
  });

  it('reloads the page content when the tenant changes', () => {
    const onLoad = vi.fn();
    const { rerender } = render(
      <ScopeRemount tenantId="t1" environmentId="prod">
        <Loader onLoad={onLoad} />
      </ScopeRemount>,
    );
    rerender(
      <ScopeRemount tenantId="t2" environmentId="prod">
        <Loader onLoad={onLoad} />
      </ScopeRemount>,
    );
    expect(onLoad).toHaveBeenCalledTimes(2);
  });

  it('keeps the page, and what was typed into it, when the environment first becomes known', () => {
    // A moment after every page load the layout learns which environment it shows. Rebuilding the page then
    // threw away whatever a quick person had already typed or chosen, and loaded everything twice.
    const onLoad = vi.fn();
    const page = (
      <>
        <Loader onLoad={onLoad} />
        <input aria-label="Label" />
      </>
    );
    const { rerender, getByLabelText } = render(<ScopeRemount tenantId={null} environmentId={null}>{page}</ScopeRemount>);
    (getByLabelText('Label') as HTMLInputElement).value = 'Before the spring launch';

    rerender(<ScopeRemount tenantId="t1" environmentId={null}>{page}</ScopeRemount>);
    rerender(<ScopeRemount tenantId="t1" environmentId="dev">{page}</ScopeRemount>);
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect((getByLabelText('Label') as HTMLInputElement).value).toBe('Before the spring launch');

    // A real switch afterwards still rebuilds it
    rerender(<ScopeRemount tenantId="t1" environmentId="prod">{page}</ScopeRemount>);
    expect(onLoad).toHaveBeenCalledTimes(2);
    expect((getByLabelText('Label') as HTMLInputElement).value).toBe('');
  });

  it('does not rebuild when the scope is briefly unknown and comes back the same', () => {
    const onLoad = vi.fn();
    const { rerender } = render(<ScopeRemount tenantId="t1" environmentId="dev"><Loader onLoad={onLoad} /></ScopeRemount>);
    rerender(<ScopeRemount tenantId={null} environmentId={null}><Loader onLoad={onLoad} /></ScopeRemount>);
    rerender(<ScopeRemount tenantId="t1" environmentId="dev"><Loader onLoad={onLoad} /></ScopeRemount>);
    expect(onLoad).toHaveBeenCalledTimes(1);
  });
});

