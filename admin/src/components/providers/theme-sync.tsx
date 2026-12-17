'use client';

import { useEffect } from 'react';
import { useTheme } from 'next-themes';

type ColorMode = 'light' | 'dark' | 'system';

/**
 * Applies the signed-in user's saved colour mode (profile → Appearance, or the
 * header toggle) when the dashboard loads, so it follows them between browsers.
 */
export function ThemeSync() {
  const { theme, setTheme } = useTheme();

  useEffect(() => {
    let cancelled = false;
    fetch('/api/user/preferences')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { preferences?: { colorMode?: ColorMode } } | null) => {
        const saved = data?.preferences?.colorMode;
        if (!cancelled && saved && saved !== theme) setTheme(saved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Only on first load; later changes come from the toggle or profile page
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
