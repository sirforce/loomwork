'use client';

import { useEffect, useRef } from 'react';

export const LEAVE_MESSAGE = 'You have unsaved theme changes. Leave without saving them?';

/** The screens that have unsaved changes to ask about now */
const guards = new Set<{ dirty: () => boolean; message: () => string }>();

/**
 * For leaving that is not a link: another environment, another workspace. Asks when a screen has unsaved changes;
 * false means the person wants to stay.
 */
export function confirmLeave(): boolean {
  for (const guard of guards) if (guard.dirty()) return window.confirm(guard.message());
  return true;
}

interface TraverseEvent extends Event { navigationType?: string }

/**
 * Warn before losing unsaved changes: closing or reloading the tab, following
 * an in-app link (the App Router has no navigation events, so link clicks are
 * caught in the capture phase and cancelled unless the person confirms), and the
 * browser's Back and Forward. `confirmLeave()` covers what is none of these.
 */
export function useUnsavedGuard(dirty: boolean, message: string = LEAVE_MESSAGE) {
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const messageRef = useRef(message);
  messageRef.current = message;

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (!window.confirm(messageRef.current)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    // Back and Forward inside the app. Browsers with the Navigation API let a traversal be refused before it happens
    const navigation = (window as unknown as { navigation?: EventTarget }).navigation;
    const onNavigate = (e: Event) => {
      const traverse = e as TraverseEvent;
      if (!dirtyRef.current || traverse.navigationType !== 'traverse' || !traverse.cancelable) return;
      if (!window.confirm(messageRef.current)) traverse.preventDefault();
    };
    // The others only say afterwards: keep it from the router and step back to where the person was. A capture
    // listener on the window runs before the router's own. (Assumes Back, which is what is pressed by far the most.)
    let returning = false;
    const onPopState = (e: PopStateEvent) => {
      if (returning) {
        returning = false;
        e.stopImmediatePropagation();
        return;
      }
      if (!dirtyRef.current || window.confirm(messageRef.current)) return;
      e.stopImmediatePropagation();
      returning = true;
      window.history.go(1);
    };
    const guard = { dirty: () => dirtyRef.current, message: () => messageRef.current };
    guards.add(guard);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    if (navigation) navigation.addEventListener('navigate', onNavigate);
    else window.addEventListener('popstate', onPopState, true);
    return () => {
      guards.delete(guard);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
      if (navigation) navigation.removeEventListener('navigate', onNavigate);
      else window.removeEventListener('popstate', onPopState, true);
    };
  }, []);
}
