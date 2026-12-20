import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAutoSave } from '@/hooks/use-auto-save';

describe('useAutoSave: what was loaded is the starting point, not a change', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const onSave = vi.fn(async () => undefined);
    const hook = renderHook(({ data, enabled, loadedKey }: { data: { text: string }; enabled: boolean; loadedKey: number }) => useAutoSave(data, onSave, { debounceMs: 3000, enabled, loadedKey }), {
      initialProps: { data: { text: '' }, enabled: false, loadedKey: 0 },
    });
    return { onSave, ...hook };
  };

  it('opening an item saves nothing, however long it stays open', async () => {
    const { onSave, rerender } = setup();
    // The item arrives: data and "loaded" change together, and saving is switched on
    rerender({ data: { text: 'Loaded text' }, enabled: true, loadedKey: 1 });
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('typing after that saves, once, after the pause', async () => {
    const { onSave, rerender } = setup();
    rerender({ data: { text: 'Loaded text' }, enabled: true, loadedKey: 1 });
    rerender({ data: { text: 'Loaded text!' }, enabled: true, loadedKey: 1 });
    await act(async () => vi.advanceTimersByTimeAsync(2999));
    expect(onSave).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(2));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({ text: 'Loaded text!' });
  });

  it('loading again (after Publish, Discard or "Use theirs") is a new starting point, and drops a save that was waiting', async () => {
    const { onSave, rerender } = setup();
    rerender({ data: { text: 'Loaded text' }, enabled: true, loadedKey: 1 });
    rerender({ data: { text: 'Typed' }, enabled: true, loadedKey: 1 });
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    rerender({ data: { text: 'What the server has now' }, enabled: true, loadedKey: 2 });
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('switched off and on again (someone else was editing) starts from what is there, and saves nothing by itself', async () => {
    const { onSave, rerender } = setup();
    rerender({ data: { text: 'Loaded text' }, enabled: true, loadedKey: 1 });
    rerender({ data: { text: 'Loaded text' }, enabled: false, loadedKey: 1 });
    rerender({ data: { text: 'Normalised by the editor' }, enabled: false, loadedKey: 1 });
    rerender({ data: { text: 'Normalised by the editor' }, enabled: true, loadedKey: 1 });
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(onSave).not.toHaveBeenCalled();
  });
});
