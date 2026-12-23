/** Unsaved changes are asked about before they are lost: by a link, by Back, by another environment or workspace. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { confirmLeave, useUnsavedGuard } from '@/lib/theme/use-unsaved-guard';

describe('the unsaved-changes guard', () => {
  let answer: boolean;
  let asked: string[];
  beforeEach(() => {
    answer = false;
    asked = [];
    vi.stubGlobal('confirm', (message: string) => { asked.push(message); return answer; });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks before another environment or workspace is shown, only while there are changes', () => {
    expect(confirmLeave()).toBe(true);
    const { rerender, unmount } = renderHook(({ dirty }) => useUnsavedGuard(dirty, 'Leave?'), { initialProps: { dirty: false } });
    expect(confirmLeave()).toBe(true);
    expect(asked).toEqual([]);
    rerender({ dirty: true });
    expect(confirmLeave()).toBe(false);
    expect(asked).toEqual(['Leave?']);
    answer = true;
    expect(confirmLeave()).toBe(true);
    unmount();
    asked = [];
    expect(confirmLeave()).toBe(true);
    expect(asked).toEqual([]);
  });

  it('keeps Back from the router when the person stays, and steps forward to where they were', () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    const router = vi.fn();
    const { rerender, unmount } = renderHook(({ dirty }) => useUnsavedGuard(dirty, 'Leave?'), { initialProps: { dirty: true } });
    window.addEventListener('popstate', router);
    try {
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(asked).toEqual(['Leave?']);
      expect(router).not.toHaveBeenCalled();
      expect(go).toHaveBeenCalledWith(1);
      // The step forward is not a navigation either, and is not asked about
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(router).not.toHaveBeenCalled();
      expect(asked).toHaveLength(1);
      // Leaving on purpose reaches the router
      answer = true;
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(router).toHaveBeenCalledTimes(1);
      // And with nothing to lose nobody is asked
      rerender({ dirty: false });
      window.dispatchEvent(new PopStateEvent('popstate'));
      expect(asked).toHaveLength(2);
      expect(router).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener('popstate', router);
      unmount();
      go.mockRestore();
    }
  });

  it('refuses a Back or Forward before it happens where the browser can (the Navigation API)', () => {
    const navigation = new EventTarget();
    vi.stubGlobal('navigation', navigation);
    const { unmount } = renderHook(() => useUnsavedGuard(true, 'Leave?'));
    const traverse = (type: string) => Object.assign(new Event('navigate', { cancelable: true }), { navigationType: type });
    const back = traverse('traverse');
    navigation.dispatchEvent(back);
    expect(back.defaultPrevented).toBe(true);
    const link = traverse('push');
    navigation.dispatchEvent(link);
    expect(link.defaultPrevented).toBe(false);
    expect(asked).toEqual(['Leave?']);
    unmount();
  });
});
