'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

export type AutoSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface UseAutoSaveOptions {
  debounceMs?: number;
  enabled?: boolean;
  /**
   * Changes whenever the data was loaded rather than typed (a counter set after each read). What is loaded is
   * the starting point, not a change: opening an item must never save it.
   */
  loadedKey?: unknown;
}

export function useAutoSave<T>(
  data: T,
  onSave: (data: T) => Promise<void>,
  options: UseAutoSaveOptions = {}
) {
  const { debounceMs = 2000, enabled = true, loadedKey } = options;
  const [status, setStatus] = useState<AutoSaveStatus>('idle');
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const previousDataRef = useRef<T>(data);
  const isMountedRef = useRef(true);

  // Deep compare function for objects
  const hasChanged = useCallback((prev: T, current: T): boolean => {
    return JSON.stringify(prev) !== JSON.stringify(current);
  }, []);

  // Save function
  const save = useCallback(
    async (dataToSave: T) => {
      if (!enabled) return;

      setStatus('saving');
      setError(null);

      try {
        await onSave(dataToSave);
        if (isMountedRef.current) {
          setStatus('saved');
          setLastSaved(new Date());
          previousDataRef.current = dataToSave;
        }
      } catch (err) {
        if (isMountedRef.current) {
          setStatus('error');
          setError(err instanceof Error ? err.message : 'Failed to save');
        }
      }
    },
    [onSave, enabled]
  );

  // Manual save function
  const saveNow = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    return save(data);
  }, [save, data]);

  // What was last loaded, or was there when saving was switched on, is what "changed" is measured against
  const startedFrom = useRef<{ enabled: boolean; loadedKey: unknown }>({ enabled: false, loadedKey });

  // Debounced auto-save
  useEffect(() => {
    if (!enabled) {
      startedFrom.current = { enabled: false, loadedKey };
      return;
    }
    if (!startedFrom.current.enabled || startedFrom.current.loadedKey !== loadedKey) {
      startedFrom.current = { enabled: true, loadedKey };
      previousDataRef.current = data;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      return;
    }

    // Check if data has changed
    if (!hasChanged(previousDataRef.current, data)) {
      return;
    }

    // Clear existing timeout
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    // Set new timeout
    timeoutRef.current = setTimeout(() => {
      save(data);
    }, debounceMs);

    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, [data, debounceMs, enabled, save, hasChanged, loadedKey]);

  // Cleanup on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  return {
    status,
    lastSaved,
    error,
    saveNow,
    hasUnsavedChanges: hasChanged(previousDataRef.current, data),
  };
}
