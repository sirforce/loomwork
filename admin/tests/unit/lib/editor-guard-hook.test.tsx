import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useEditorGuard } from '@/hooks/use-editor-guard';

describe('useEditorGuard (spec 076)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('runs saves one at a time, each from the version the one before it made', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
    const { result } = renderHook(() => useEditorGuard({ item: null, what: 'page', labels: () => [], mine: () => ({}), theirs: async () => ({}), saveMine: async () => undefined, reload: async () => undefined }));
    act(() => result.current.loaded(3));
    const bases: Array<number | undefined> = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => {
      // An autosave that is slow, and a Publish clicked while it is on its way
      first = result.current.save(async (base) => {
        bases.push(base);
        await held;
        return { version: 4 };
      });
      second = result.current.save(async (base) => {
        bases.push(base);
        return { version: 5 };
      });
    });
    await vi.waitFor(() => expect(bases).toEqual([3]));
    // The second waits for the first
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(bases).toEqual([3]);
    await act(async () => {
      release();
      await first;
      await second;
    });
    expect(bases).toEqual([3, 4]);
  });

  it('a save that fails for another reason does not hold up the next', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ data: [] })));
    const { result } = renderHook(() => useEditorGuard({ item: null, what: 'page', labels: () => [], mine: () => ({}), theirs: async () => ({}), saveMine: async () => undefined, reload: async () => undefined }));
    act(() => result.current.loaded(1));
    await act(async () => {
      await expect(result.current.save(async () => Promise.reject(new Error('network')))).rejects.toThrow('network');
    });
    expect(result.current.stale).toBeNull();
    const bases: Array<number | undefined> = [];
    await act(async () => {
      await result.current.save(async (base) => {
        bases.push(base);
        return { version: 2 };
      });
    });
    expect(bases).toEqual([1]);
  });
});
