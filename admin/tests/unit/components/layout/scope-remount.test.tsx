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
});
